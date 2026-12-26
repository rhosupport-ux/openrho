/**
 * Dictation in the desktop app: on this computer unless the person chose RHOBEAR (or this computer cannot run it and
 * they are signed in). The window sends sound in and pulls what was heard out, one event at a time.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  createDictationKit,
  createTurnKit,
  listenHosted,
  loadDictationConfig,
  loadTurnConfig,
  type DictationEvent as EngineDictationEvent,
  type DictationSession,
  type EngineProcess,
  type TurnSession,
  type TurnSettings,
} from "@openrho/voice-kit"
import type { DictationEvent, DictationSource, DictationState } from "@openrho/app/dictation-platform"

// What a turn's own detector takes to be sure that somebody speaks, and then some: the first word is whole.
const BEFORE_SPEECH = 16_000

type Running = {
  id: number
  /** The window that started it: a window that goes away holds nothing, and the ear must not stay closed. */
  window: number
  /** A talk's sound from before anybody spoke, newest last; gone once somebody does. */
  held?: Float32Array[]
  session?: DictationSession
  turn?: TurnSession
  /** Sound and the end that came before the session was up. */
  early: ((session: DictationSession, turn?: TurnSession) => void)[]
  events: DictationEvent[]
  wake?: () => void
  over: boolean
}

const total = (pieces: Float32Array[]) => pieces.reduce((sum, piece) => sum + piece.length, 0)

/** A session that begins with the first sound written to it. */
function whenHeard(begin: () => DictationSession, nobody: () => void): DictationSession {
  let session: DictationSession | undefined

  return {
    write: (samples) => (session ??= begin()).write(samples),
    finish: () => (session ? session.finish() : nobody()),
    cancel: () => session?.cancel(),
  }
}

export function createDictationService(options: {
  home: string
  engine: () => EngineProcess
  turnEngine?: () => EngineProcess
  unavailable?: () => string | null
  /** RHOBEAR's address and key, read only when a dictation goes through it. */
  hosted: { ready: () => boolean; route: () => Promise<{ baseUrl: string; key: string }> }
  fetch?: typeof fetch
  /** A dictation opened or ended: the ear must not keep the microphone beside it. */
  onActive?: (active: boolean, window: number) => void
}) {
  const config = loadDictationConfig()
  const turnConfig = loadTurnConfig()
  const file = join(options.home, "dictation.json")

  const kit = createDictationKit({
    config,
    dir: join(options.home, config.model.id),
    engine: options.engine,
    unavailable: options.unavailable,
    fetch: options.fetch,
  })

  const turns = createTurnKit({
    config: turnConfig,
    dir: join(options.home, turnConfig.model.id),
    engine: options.turnEngine ?? options.engine,
    unavailable: options.unavailable,
    fetch: options.fetch,
  })

  let running: Running | undefined
  let count = 0
  // Someone pressed Cancel: nothing is fetched by itself until the app starts again.
  let declined = false

  const saved = () => {
    try {
      const value = JSON.parse(readFileSync(file, "utf8"))

      return { source: value.source === "rhobear" ? "rhobear" : "local", asked: value.asked === true } as const
    } catch {
      return { source: "local", asked: false } as const
    }
  }

  const save = (change: { source?: DictationSource; asked?: boolean }) => {
    mkdirSync(options.home, { recursive: true })
    writeFileSync(file, JSON.stringify({ ...saved(), ...change }))
  }

  const chosen = (): DictationSource => saved().source

  const state = (): DictationState => {
    const hostedReady = options.hosted.ready()
    const local = kit.status()

    return {
      source: hostedReady && (chosen() === "rhobear" || local.state === "unavailable") ? "rhobear" : "local",
      hostedReady,
      credit: config.credit,
      local,
      turn: { credit: turnConfig.credit, local: turns.status() },
    }
  }

  const tell = (run: Running, event: DictationEvent) => {
    if (run.over) return

    // Only the newest words matter to a window that fell behind.
    if (event.type === "words" && run.events.at(-1)?.type === "words") run.events.pop()
    run.events.push(event)
    run.over = event.type === "done" || event.type === "error"

    if (run.over) options.onActive?.(false, run.window)

    run.wake?.()
  }

  const drop = () => {
    const run = running
    running = undefined

    if (!run) return
    options.onActive?.(false, run.window)
    run.over = true
    run.session?.cancel()
    run.turn?.cancel()
    run.wake?.()
  }

  const act = (id: number, action: (session: DictationSession, turn?: TurnSession) => void) => {
    if (running?.id !== id) return

    if (running.session) return action(running.session, running.turn)
    running.early.push(action)
  }

  const open = async (run: Running, settings?: TurnSettings) => {
    const on = (event: EngineDictationEvent) => {
      if (event.type === "words") return tell(run, { type: "words", settled: event.settled, live: event.live })

      if (event.type === "done") return tell(run, { type: "done", text: event.text })

      return tell(run, { type: "error", message: event.message })
    }

    // In a talk the microphone is open all the time, so RHOBEAR is reached only for somebody who speaks.
    const hosted = state().source === "local" ? undefined : await options.hosted.route()

    const session = !hosted
      ? kit.start(on)
      : settings
        ? whenHeard(
            () => listenHosted(hosted, on),
            () => on({ type: "done", text: "" }),
          )
        : listenHosted(hosted, on)

    const turn = settings
      ? turns.start((event) => {
          if (running?.id !== run.id) return

          if (event.type === "speech") {
            const held = run.held
            run.held = undefined
            act(run.id, (heard) => held?.forEach((samples) => heard.write(samples)))

            return tell(run, { type: "speech", speaking: event.speaking })
          }

          if (event.type === "error") return tell(run, { type: "error", message: event.message })
          act(run.id, (heard) => heard.finish())
        }, settings)
      : undefined

    // Cancelled while the key was being read.
    if (running !== run) {
      session.cancel()
      turn?.cancel()

      return
    }

    run.session = session
    run.turn = turn
    run.early.splice(0).forEach((act) => act(session, turn))
  }

  return {
    state,
    download() {
      // The person asked for dictation on this computer: from now on an unfinished fetch may go on by itself.
      save({ asked: true })

      return Promise.all([kit.download(), turns.download()]).then(() => undefined)
    },
    cancelDownload() {
      declined = true
      save({ asked: false })
      kit.cancelDownload()
      turns.cancelDownload()
    },
    /**
     * Goes on with a fetch the person once asked for: it resumes where it stopped, and tries again later when it could
     * not. Before they ask, nothing is fetched.
     */
    async keepReady(againMs = 10 * 60_000) {
      const wanted = () =>
        !declined &&
        saved().asked &&
        state().source === "local" &&
        ["needs_download", "downloading", "error"].includes(kit.status().state)

      while (wanted()) {
        await kit.download()

        if (!wanted()) return
        // Waiting to try again must not keep the app alive.
        await new Promise<void>((resolve) => void setTimeout(resolve, againMs).unref?.())
      }
    },
    choose(source: DictationSource) {
      save({ source })

      // Nobody waits for the model any more; what is there of it stays for another time.
      if (state().source === "rhobear") kit.cancelDownload()

      return state()
    },
    start(settings?: TurnSettings, window = 0) {
      drop()

      const id = ++count

      const run: Running = settings
        ? { id, window, early: [], events: [], over: false, held: [] }
        : { id, window, early: [], events: [], over: false }

      running = run
      options.onActive?.(true, window)
      void open(run, settings).catch((error) =>
        tell(run, { type: "error", message: error instanceof Error ? error.message : String(error) }),
      )

      return run.id
    },
    /** 16-bit mono sound at 16 kHz. */
    hear(id: number, bytes: Uint8Array) {
      const samples = Float32Array.from(
        new Int16Array(bytes.slice().buffer, 0, bytes.byteLength >> 1),
        (value) => value / 32768,
      )

      act(id, (session, turn) => {
        const held = running?.held

        if (held) {
          held.push(samples)

          while (held.length > 1 && total(held.slice(1)) >= BEFORE_SPEECH) held.shift()
        } else session.write(samples)
        turn?.write(samples)
      })
    },
    finish: (id: number) =>
      act(id, (session, turn) => {
        turn?.cancel()
        session.finish()
      }),
    cancel(id: number) {
      if (running?.id === id) drop()
    },
    async next(id: number): Promise<DictationEvent | undefined> {
      const run = running

      if (run?.id !== id) return
      const event = run.events.shift()

      if (event) return event

      if (run.over) {
        running = undefined

        return
      }

      await new Promise<void>((resolve) => (run.wake = resolve))

      return this.next(id)
    },
    close() {
      drop()
      kit.cancelDownload()
      turns.cancelDownload()
      kit.close()
      turns.close()
    },
  }
}
