import { batch, createSignal, onCleanup, untrack } from "solid-js"
import type {
  DictationEar,
  DictationLocalState,
  DictationPlatform,
  DictationSource,
  DictationState,
} from "@/runtime/platform/dictation"
import type { Capture } from "./capture"
import { microphoneFailure, type MicrophoneFailure } from "./microphone"
import { createDictationDraft, type DictationBox } from "./draft"

export type DictationPhase =
  | { type: "idle" }
  | { type: "starting" }
  | { type: "listening" | "finishing"; source: DictationEar }
  | { type: "downloading"; done: number; total: number; hostedReady: boolean }
  /** The download just finished; the next press listens. */
  | { type: "downloaded" }
  /** `other` is the way to dictate that is left to try. */
  | { type: "failed"; reason: MicrophoneFailure | "error"; message?: string; other?: DictationSource }

// People let go of the key on their last word, so the microphone stays open a moment longer.
const TAIL_MS = 250

const POLL_MS = 400

// Nobody has said a word for this long: the microphone was forgotten, and through RHOBEAR it costs by the second.
const QUIET_MS = 120_000

type Caller = {
  /** How long it waits for somebody to speak; for as long as it takes without it. */
  firstWordMs?: number
  pauseMs: number
  threshold?: number
  interruptMs?: number
  /** `touched`: the person typed or attached something meanwhile, so the box holds more than spoken words. */
  done: (touched: boolean) => void
}

/** Everything that would be sent, to see whether the person changed it. */
const contents = (box: DictationBox) => `${box.attached()} ${box.text()}`

function pending(state: DictationState, turn: boolean): DictationLocalState {
  if (state.source === "local" && state.local.state !== "ready") return state.local

  if (turn && state.turn.local.state !== "ready") return state.turn.local

  return { state: "ready" }
}

export function createDictation(input: {
  platform: DictationPlatform
  box: () => DictationBox
  /** Asks the system for the microphone (macOS); false when it said no. */
  allowed?: () => Promise<boolean>
  open: (onSound: (samples: Uint8Array<ArrayBuffer>, level: number) => void) => Promise<Capture>
  /** The microphone is about to open here: a talk in another window lets go of it. */
  takes?: () => void
  quietMs?: number
  /** The box is on screen: one that is not never starts listening by itself. */
  visible?: () => boolean
  /** Speech starts or ends; start stops the current speaker before another frame is played. */
  onSpeech?: (speaking: boolean) => void
  /** The words are in the box and the person can go on typing. */
  onFinished: () => void
}) {
  const [phase, setPhase] = createSignal<DictationPhase>({ type: "idle" })
  const [level, setLevel] = createSignal(0)
  let capture: Capture | undefined
  let session: number | undefined
  // The orb listens on its own terms: it stops at a pause and says when the words are in the box.
  let caller: Caller | undefined
  let quiet: ReturnType<typeof setTimeout> | undefined
  // Bumped by every start and stop, so what an older one still had under way is dropped.
  let turn = 0

  const silence = () => {
    clearTimeout(quiet)
    capture?.stop()
    capture = undefined
    setLevel(0)
  }

  const cancel = () => {
    turn++
    silence()

    if (session !== undefined) void input.platform.cancel(session)
    session = undefined
    caller = undefined
    setPhase({ type: "idle" })
  }

  onCleanup(cancel)

  const fail = (reason: MicrophoneFailure | "error", state: DictationState | undefined, text?: string) => {
    cancel()
    const other = state && state.source !== "local" ? "local" : state?.hostedReady ? "rhobear" : undefined
    setPhase({ type: "failed", reason, message: text, other: reason === "error" ? other : undefined })
  }

  const download = async (mine: number) => {
    const finished = input.platform.download().then(() => true)

    while (mine === turn) {
      const state = await input.platform.state()

      if (mine !== turn) return

      const local = pending(state, !!caller)

      if (local.state === "ready") {
        const by = caller

        // Whoever pressed the orb is still waiting to talk. A press of the button has long been let go.
        if (by && !unseen(by)) return void begin(by)

        return void setPhase({ type: "downloaded" })
      }

      if (local.state === "error" || local.state === "unavailable") return fail("error", state, local.reason)

      // Cancelled, perhaps in another window.
      if (local.state === "needs_download") return cancel()

      if (local.state === "downloading")
        setPhase({
          type: "downloading",
          done: local.done,
          total: local.total,
          hostedReady: state.hostedReady,
        })

      await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, POLL_MS))])
    }
  }

  const listenOn = (wait: "firstWordMs" | "pauseMs") => {
    clearTimeout(quiet)
    const by = caller

    if (by && wait === "firstWordMs" && by.firstWordMs === undefined) return
    // Nobody said a word: there is nothing to write down, so nothing is asked of whoever would.
    quiet = setTimeout(
      () => {
        if (!by || wait !== "firstWordMs" || caller !== by) return finish()
        cancel()
        by.done(false)
      },
      by?.[wait] ?? input.quietMs ?? QUIET_MS,
    )
  }

  const listen = async (mine: number, state: DictationState, box: DictationBox, pressed: string) => {
    const by = caller
    const write = createDictationDraft(box)

    const id = await input.platform.start(
      by ? { threshold: by.threshold ?? 0.5, pauseMs: by.pauseMs, interruptMs: by.interruptMs ?? 120 } : undefined,
    )

    // Let go before it started: nothing was said.
    if (mine !== turn) return void input.platform.cancel(id)
    session = id
    let left = pressed
    let touched = false
    // Something here hears where a turn ends: then a pause between two words is not for us to judge.
    let judged = false
    setPhase({ type: "listening", source: state.source })
    listenOn("firstWordMs")

    while (true) {
      const event = await input.platform.next(id)

      if (session !== id) return

      if (!event) return cancel()

      if (event.type === "error") return fail("error", state, event.message)

      if (event.type === "speech") {
        input.onSpeech?.(event.speaking)

        if (event.speaking) {
          judged = true
          clearTimeout(quiet)
          quiet = setTimeout(finish, input.quietMs ?? QUIET_MS)
          continue
        }

        silence()
        setPhase({ type: "finishing", source: state.source })
        continue
      }

      if (contents(box) !== left) touched = true

      // The question was sent or cleared while they spoke.
      if (!write(event)) return cancel()
      left = contents(box)

      if (event.type === "words") {
        if (!judged) listenOn("pauseMs")
        continue
      }

      const by = caller
      session = undefined
      cancel()

      return by ? by.done(touched) : input.onFinished()
    }
  }

  /** Nobody pressed the button, and the box that shows the microphone is open is not on screen. */
  const unseen = (by: Caller | undefined) => !!by && input.visible?.() === false

  const start = async (by?: Caller) => {
    // At once, so nobody sees it idle when it goes on from the download.
    batch(() => {
      cancel()
      setPhase({ type: "starting" })
    })
    caller = by
    const mine = ++turn
    const box = input.box()
    // From the press on: what is typed while the microphone opens is not spoken either.
    const pressed = contents(box)
    const state = await input.platform.state()

    if (mine !== turn) return

    if (pending(state, !!by).state !== "ready") return download(mine)

    if (input.allowed && !(await input.allowed())) return mine === turn ? fail("microphone", state) : undefined

    if (mine !== turn) return

    if (unseen(by)) return cancel()
    input.takes?.()

    // Sound from before the dictation has its id is kept and sent first, so the first word is never lost.
    const early: Uint8Array<ArrayBuffer>[] = []

    let missing: MicrophoneFailure = "microphone"

    const opened = await input
      .open((samples, loudness) => {
        setLevel(loudness)

        if (session === undefined) return void early.push(samples)
        early.splice(0).forEach((piece) => void input.platform.hear(session!, piece))
        void input.platform.hear(session, samples)
      })
      .catch((error) => {
        missing = microphoneFailure(error)

        return undefined
      })

    if (mine !== turn) return opened?.stop()

    if (unseen(by)) {
      opened?.stop()

      return cancel()
    }

    if (!opened) return fail(missing, state)
    capture = opened

    return listen(mine, state, box, pressed)
  }

  const begin = (by?: Caller): Promise<void> =>
    start(by).catch((error) => fail("error", undefined, error instanceof Error ? error.message : String(error)))

  const finish = () => {
    const current = untrack(phase)

    if (current.type !== "listening" || session === undefined) return
    const id = session
    setPhase({ type: "finishing", source: current.source })
    setTimeout(() => {
      if (session !== id) return
      silence()
      void input.platform.finish(id)
    }, TAIL_MS)
  }

  return {
    phase,
    level,
    /** Starts a dictation. What goes wrong shows in `phase`. */
    start: (by?: Caller) => void begin(by),
    /** The person ends it: the words stay in the box, even if the orb had started it. */
    finish() {
      caller = undefined
      finish()
    },
    /** The one that started it ends it, and hears when the words are in the box. */
    complete: finish,
    /** Lets go: ends one that is listening, and drops one that had not started. */
    release: () => (untrack(phase).type === "starting" ? cancel() : finish()),
    busy: () => ["starting", "listening", "finishing"].includes(phase().type),
    cancel,
    /** Stops one that is still its starter's; words the person has taken over stay theirs. */
    drop(by: Caller) {
      if (caller === by) cancel()
    },
    cancelDownload() {
      cancel()
      void input.platform.cancelDownload()
    },
    /** Listens through the other one from now on, starting at once. */
    async use(source: DictationSource) {
      cancel()
      await input.platform.choose(source)
      void begin()
    },
  }
}

export type Dictation = ReturnType<typeof createDictation>
