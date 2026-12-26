/** Reads a text aloud: pulls sentences from the voice host and gives them to the Listen bar's player, which keeps them. */
import { batch, createSignal, untrack } from "solid-js"
import { TALK_KEY } from "@/voice/live"
import type { Agent } from "@openrho/schema/agent"
import type { VoiceOutput, VoicePlatform, VoiceSettingsState } from "@/runtime/platform/voice"
import type { Player, PlayerState } from "./player"
import { spokenText } from "./spoken"
import { createWild } from "./wild"

/** Sound made ahead of the person, in seconds: forward 15 twice lands on something, and no answer is made (or paid for)
 * that nobody listens to. */
const AHEAD = 30

/**
 * Silence this long says what is going on; `patience` of it, with nothing moving, ends the reading and says why. Sound
 * that is made has `speaker` to come out.
 */
const TIMES = { quiet: 1500, patience: 10_000, speaker: 3000, look: 500 }

/** What the person waits for: the free voice's files, or the voice itself. */
export type ReaderWait = { state: "downloading"; done: number; total: number } | { state: "preparing" }

/** Sound the voice made, kept to play later: 16-bit mono, as the voice host hands it over. */
export type Piece = { samples: Uint8Array; sampleRate: number }

/** Less than this much of a short word is left: the answer lets it finish instead of cutting it. */
const GRACE = 0.5

/** A short fade before sound that ran wild is let go: long enough to avoid a click, short enough to feel immediate. */
const FADE = { ms: 40, steps: 4 }

/** Read again and wild again: the window says this one line, and the queue goes on with the next message. */
export const VOICE_STUCK = "voice stuck"

/** Why a silent reading ends; the window has the words. The voice made nothing. */
export const NO_SOUND = "no sound"

export const STOPPED = "voice stopped"

export const NO_SPEAKER = "no speaker"

export function createReader(
  voice: VoicePlatform,
  /** Told why a reading stopped, and how to go on with another voice when there is one. */
  onError: (message: string, other?: { output: VoiceOutput; use: () => void }) => void,
  createPlayer: (options?: { audio?: HTMLAudioElement }) => Player,
  /** How fast it speaks: 1 is as recorded. The voice keeps its pitch. */
  rate: () => number = () => 1,
  times = TIMES,
  /** Told the reading that is sounding, or undefined once none is: the ear must stay closed for all of it. */
  onPlaying: (key: string | undefined) => void = () => {},
) {
  const [playing, setPlaying] = createSignal<string>()
  // The reading sounds until its last piece was played, which is what closes the ear, not the end of the making.
  let sounded: string | undefined

  const playingNow = (key: string | undefined) => {
    if (sounded === key) return

    sounded = key
    setPlaying(key)
    onPlaying(key)
  }

  // The voice takes a moment to load, and a while the first time: true once there is sound.
  const [sounding, setSounding] = createSignal(false)
  // The reading waits where it is, for the person to go on with it: the reply shows its Listen bar, not the stop.
  const [paused, setPaused] = createSignal(false)
  const [waiting, setWaiting] = createSignal<ReaderWait>()
  const [opened, setOpened] = createSignal<string>()
  // The last reading. It stays after its end, so the person can go back in it.
  let current: Player | undefined
  let heard: string | undefined
  // Whether the reading in progress is a short word made ahead, which the answer may let finish.
  let currentSoft = false
  let currentOff: (() => void) | undefined
  // Where a reading was when the person began to speak, and the text and the voice it was measured in: its Listen
  // button goes on from there.
  let place: { key: string; at: number; text: string; selection?: Agent.Voice } | undefined
  // The text and the voice of the reading in progress, for the place above.
  let currentText = ""
  let currentSelection: Agent.Voice | undefined
  // True while one reading makes way for another, which is not the person closing it.
  let replacing = false
  // A word that was let finish while the next reading already stands: stopping stops it too.
  let trailing: Player | undefined

  const look = () =>
    voice.state().then(
      (reply) => reply.state,
      () => undefined,
    )

  // The voice that is free to the person, or the one they are signed in for.
  const another = (state: VoiceSettingsState | undefined): VoiceOutput | undefined => {
    if (!state || state.output === "off") return undefined

    if (state.output !== "local") return state.status.state === "unavailable" ? undefined : "local"

    return state.hostedReady ? "rhobear" : undefined
  }

  const stop = () => {
    heard = undefined
    trailing?.destroy()
    trailing = undefined

    replacing = true

    if (current) current.destroy()
    else void voice.stop()
    replacing = false
  }

  const start = (key: string, text: string, selection?: Agent.Voice, made?: readonly Piece[], soft = false) => {
    // The answer always wins; a short word that is nearly done is not cut in the middle: it ends, and the answer
    // follows. Anything else gives way now.
    const before = current?.state()
    const left = before && before.length !== null ? before.length - before.position : undefined
    // A word that already failed or ended will never say it is over: it is not waited for.
    const going = before?.status === "playing" || before?.status === "loading"
    const ending = currentSoft && going && left !== undefined && left > 0 && left <= GRACE
    // Settles when that word is over, so the answer does not sound on top of it.
    let clear: Promise<void> | undefined

    if (ending) {
      const previous = current!

      // Its own listener would clear the new reading's signals when it ends, so it is let go first.
      currentOff?.()
      currentOff = undefined
      trailing = previous
      clear = new Promise((resolve) =>
        previous.on(({ status }) => {
          if (status !== "ended" && status !== "error" && status !== "closed") return

          if (trailing === previous) trailing = undefined
          resolve()

          if (status !== "closed") previous.destroy()
        }),
      )
    } else stop()

    const sound = createRestartingPlayer(createPlayer)
    const player = sound.player
    let closed = false
    let wake = () => {}

    let over = () => {}

    const off = player.on(({ status }) => {
      if (closed) return

      if (status === "closed") {
        if (!replacing && place?.key === key) place = undefined
        close()
      } else {
        playingNow(status === "ended" || status === "error" ? undefined : key)
        setSounding(status === "playing")
        setPaused(status === "paused")
        heard = status === "ended" ? key : undefined

        // Heard to its end: the next Listen starts at the beginning, not where it once waited.
        if (status === "ended" && place?.key === key) place = undefined
      }

      wake()

      if (status === "ended" || status === "closed") over()
    })

    currentOff = off

    // How much is made ahead of the person, or of the place they asked for.
    const ahead = () => {
      const { made, position, waitingFor } = player.state()

      return made - (waitingFor ?? position)
    }

    const close = () => {
      closed = true
      off()

      if (currentOff === off) currentOff = undefined
      current = undefined
      currentSoft = false
      playingNow(undefined)
      setOpened(undefined)
      setSounding(false)
      setPaused(false)
      setWaiting(undefined)
      void voice.stop()
    }

    // Says what the person waits for while there is no sound, and gives up when nothing moves.
    const silence = new Promise<never>((_, reject) => {
      let since = Date.now()
      let quiet = since
      let madeAt: number | undefined
      let done = -1
      let had = 0
      let waited: number | null = null

      const watch = async () => {
        while (true) {
          await new Promise((resolve) => setTimeout(resolve, times.look))
          const state = player.state()
          const { status, made, position, waitingFor } = state

          // Lets go of a voice that never answers; `fail` knows that the person closed it.
          if (closed) return reject(new Error("closed"))

          if (status === "ended" || status === "closed") return

          // The speaker or the sound itself failed: the reading is over, and the person is told why.
          if (status === "error") return reject(new Error(state.error ?? NO_SOUND))

          if (status !== "loading") {
            since = quiet = Date.now()
            madeAt = undefined
            setWaiting(undefined)
            continue
          }

          // Only a place that is not waited for says the speaker is at fault; a forward place is still being made.
          madeAt = state.waitingFor === null && state.made - state.position > 0 ? (madeAt ?? Date.now()) : undefined
          const voiceStatus = madeAt ? undefined : (await look())?.status

          if (closed) return reject(new Error("closed"))

          if (voiceStatus?.state === "downloading") {
            if (voiceStatus.done !== done) since = Date.now()
            done = voiceStatus.done
            setWaiting({ state: "downloading", done, total: voiceStatus.total })
          } else if (Date.now() - quiet >= times.quiet) setWaiting({ state: "preparing" })

          // Sound that comes in is progress, and so is a new place asked for; the player's own first place, 0, is
          // not. A person waiting ahead is not silent while the voice still makes the sound they wait for.
          if (made > had || waitingFor !== waited) since = Date.now()
          waited = waitingFor
          had = made

          if (Date.now() - since < times.patience) continue

          if (made === 0) return reject(new Error(NO_SOUND))

          // Heard something that then stopped, or reached the end of what was made: the voice stopped halfway.
          if (madeAt === undefined || position > 0) return reject(new Error(STOPPED))

          // Sound that was made and never came out: the computer plays nothing.
          if (Date.now() - madeAt >= times.speaker) return reject(new Error(NO_SPEAKER))
        }
      }

      void watch()
    })

    const patiently = <T>(answer: Promise<T>) => Promise.race([answer, silence])

    const make = async () => {
      // Sound made ahead: it is played at once, with no voice call and nothing to wait for.
      if (made) {
        for (const piece of made) player.add(piece)
        player.end()

        return true
      }

      // One new try, never a loop of tries: a voice that ran wild is read once more from the beginning of this text.
      let tries = 0

      while (!closed) {
        const id = await patiently(voice.speakStart(text, selection))
        const wild = createWild(text)

        while (!closed) {
          if (ahead() >= AHEAD) {
            await patiently(new Promise<void>((resolve) => (wake = resolve)))
            continue
          }

          const chunk = await patiently(voice.speakNext(id))

          if (closed) break

          if (chunk.error) throw new Error(chunk.error)

          if (chunk.done || !chunk.samples || !chunk.sampleRate) {
            // The next answer waits until the last piece of this one was heard.
            const last = new Promise<void>((resolve) => (over = resolve))
            player.end()
            await patiently(last)

            return true
          }

          if (wild.feed({ samples: chunk.samples, sampleRate: chunk.sampleRate }).state === "wild") {
            // Stop this reading at once, at the source too; the sound made so far goes with a short fade.
            if (tries > 0) {
              // Read again and still wild: close it, say so once, and let the queue go on with the next message.
              await sound.finish()
              heard = key
              onError(VOICE_STUCK)

              return true
            }

            tries++
            await Promise.all([sound.again(), voice.stop()])
            break
          }

          player.add({ samples: chunk.samples, sampleRate: chunk.sampleRate })
        }
      }

      return true
    }

    let failing: Promise<boolean> | undefined

    const fail = (cause: unknown) =>
      (failing ??= (async () => {
        if (closed) return true
        const message = cause instanceof Error ? cause.message : String(cause)
        player.fail(message)
        setWaiting(undefined)

        // A word made ahead that cannot be played stays quiet; a real sentence says why.
        if (soft) return false
        void voice.stop()
        // Another voice does not help a computer that plays nothing.
        const output = message === NO_SPEAKER ? undefined : another(await look())
        onError(
          message,
          output && {
            output,
            use: () =>
              void voice
                .choose({ output })
                // Without the chat's own voice: it belongs to the service left behind, and would pull the reading back.
                .then((reply) => (reply.error ? onError(reply.error) : start(key, text))),
          },
        )

        return false
      })())

    current = player
    currentSoft = soft
    currentText = text
    currentSelection = selection
    setPaused(false)
    playingNow(key)
    player.rate(rate())

    if (clear)
      void clear.then(() => {
        if (!closed) player.play()
      })
    else player.play()

    // A short text is all made before the speaker had its chance; made-ahead sound only has to let go, quietly.
    if (made)
      silence.catch((error) => {
        if (player.state().status !== "error") player.fail(error instanceof Error ? error.message : String(error))
      })
    else silence.catch(fail)

    /** True when it was read or the person closed it; false when it could not. */
    const done = make().catch(fail)

    return { player, done }
  }

  return {
    playing,
    sounding,
    /** The reading waits where it is, for the person to go on with it. */
    paused,
    /** What is going on while there is no sound yet; undefined while there is. */
    waiting,
    stop,
    /** The reading that was heard to its end, or stopped because the voice ran wild twice; none once the person
     * stopped it or another began. */
    heard: () => heard,
    /** The person began to speak or dictate: the reading waits where it is. */
    hold() {
      const key = untrack(playing)

      // A reading already over keeps its bar, with the time and the way back in it.
      if (current && !key) return

      // What a talk says has no button to go on with, and a voice with no player here has no place to keep.
      if (!current || !key || currentSoft || key.startsWith(TALK_KEY)) return stop()
      place = { key, at: current.state().position, text: currentText, selection: currentSelection }
      current.pause()
    },
    /** For the Listen bar: starts reading and gives its player at once; the sentences follow. */
    open(key: string, text: string, selection?: Agent.Voice) {
      // One step for the screen: playing before opened, even for a moment, takes the bar out as it is pressed.
      return batch(() => {
        const held = place?.key === key ? place : undefined
        place = held ? undefined : place

        // Still here: the same sound goes on, with nothing made (or paid for) twice. A place is measured in one
        // sentence group and the voice that read it; the bar's text has that group and the reply after it.
        const player =
          held && current && untrack(playing) === key
            ? current
            : start(key, held ? spokenFrom(text, held.text) : text, held ? held.selection : selection).player

        if (held && player !== current) player.seek(held.at)
        else if (held && player.state().position < held.at) player.seek(held.at - player.state().position)
        setOpened(key)

        return player
      })
    },
    /** The reading that has its bar open. */
    opened,
    /** Reads a text aloud; false when it could not and the window says why. */
    read: (key: string, text: string, selection?: Agent.Voice) => start(key, text, selection).done,
    /** Plays sound that was made ahead: no voice call, no wait, and no word about it if it cannot play. */
    ready: (key: string, pieces: readonly Piece[]) => start(key, "", undefined, pieces, true).done,
    /** How loud the voice is now, 0 to 1. */
    level: () => (sounding() ? (current?.level() ?? 0) : 0),
    toggle: (key: string, text: string, selection?: Agent.Voice) =>
      playing() === key ? stop() : void start(key, text, selection),
  }
}

/** The held group and the rest of the bar's text after it: what going on from a place says, in the words of the ear. */
function spokenFrom(text: string, group: string) {
  const spoken = spokenText(text)
  const at = spoken.indexOf(group)

  if (at >= 0) return spoken.slice(at)

  // A group joined across a line break has spaces where the reply has one: look for it again in one line.
  const flat = spoken.replace(/\s+/g, " ")
  const flatAt = flat.indexOf(group)

  return flatAt < 0 ? group : flat.slice(flatAt)
}

/**
 * The player a reading holds, with a way to let go of the sound made so far and begin again. A reading that ran wild
 * is read once more from its beginning in the same bar, and the sound stops with a short fade, not a click.
 */
function createRestartingPlayer(create: (options?: { audio?: HTMLAudioElement }) => Player) {
  const listeners = new Set<(state: PlayerState) => void>()
  let inner: Player
  let audio: HTMLAudioElement | undefined
  let off: (() => void) | undefined
  let closed = false
  // The speed belongs to the reading, not to the player a retry replaces.
  let speed = 1

  const attach = () => {
    audio = typeof Audio === "undefined" ? undefined : new Audio()
    inner = create(audio ? { audio } : undefined)

    if (speed !== 1) inner.rate(speed)
    off = inner.on((state) => {
      if (closed) return

      for (const listener of listeners) listener(state)
    })
  }

  const fade = async () => {
    if (!audio) return
    const from = audio.volume

    for (let step = 1; step <= FADE.steps; step++) {
      audio.volume = Math.max(0, from * (1 - step / FADE.steps))
      await new Promise((resolve) => setTimeout(resolve, FADE.ms / FADE.steps))
    }
  }

  attach()

  const player: Player = {
    add: (piece) => inner.add(piece),
    end: () => inner.end(),
    fail: (message) => inner.fail(message),
    play: () => inner.play(),
    pause: () => inner.pause(),
    seek: (seconds) => inner.seek(seconds),
    rate: (value) => {
      speed = value
      inner.rate(value)
    },
    level: () => inner.level(),
    state: () => inner.state(),
    on(listener) {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    destroy() {
      if (closed) return

      off?.()
      inner.destroy()
      closed = true

      for (const listener of [...listeners]) listener(inner.state())
      listeners.clear()
    },
  }

  return {
    player,
    /** Lets the sound made so far go with a short fade, then gives a fresh player for the same text. */
    async again() {
      if (closed) return

      await fade()

      if (closed) return

      off?.()
      inner.destroy()
      attach()
      // The reading goes on at once, as it did before it ran wild.
      inner.play()

      for (const listener of listeners) listener(inner.state())
    },
    /** Lets the sound go with a short fade, then closes it. */
    async finish() {
      if (closed) return

      await fade()

      if (closed) return

      off?.()
      inner.destroy()
      closed = true

      for (const listener of [...listeners]) listener(inner.state())
      listeners.clear()
    },
  }
}
