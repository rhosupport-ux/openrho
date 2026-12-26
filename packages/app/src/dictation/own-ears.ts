import type { DictationEvent, DictationPlatform } from "@/runtime/platform/dictation"
import type { ServerApi } from "@/runtime/server/api"

type Write = ServerApi["experimental"]["voice"]["transcription"]

const RATE = 16_000

// Quieter than this is a room, not a voice.
const VOICE_LEVEL = 0.02

/** The recording as a WAV file: 16-bit mono at the rate the microphone is opened with. */
export function wav(sound: readonly Uint8Array[]) {
  const size = sound.reduce((sum, piece) => sum + piece.length, 0)
  const file = new Uint8Array(44 + size)
  const view = new DataView(file.buffer)
  const word = (at: number, text: string) => file.set(new TextEncoder().encode(text), at)
  word(0, "RIFF")
  view.setUint32(4, 36 + size, true)
  word(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, "data")
  view.setUint32(40, size, true)
  let at = 44

  for (const piece of sound) {
    file.set(piece, at)
    at += piece.length
  }

  return file
}

function speaks(piece: Uint8Array) {
  const samples = new DataView(piece.buffer, piece.byteOffset, piece.byteLength)
  let sum = 0
  const count = piece.byteLength >> 1

  for (let index = 0; index < count; index++) sum += (samples.getInt16(index * 2, true) / 32_768) ** 2

  return count > 0 && Math.sqrt(sum / count) > VOICE_LEVEL
}

type Session = {
  sound: Uint8Array[]
  events: DictationEvent[]
  over: boolean
  quit: AbortController
  wake?: () => void
}

/**
 * The desktop's dictation, or a maker's the person has a key for. A maker writes down one whole recording, so the words
 * come when the person has finished; until then the only news is that they are still speaking.
 */
export function withOwnEars(
  dictation: DictationPlatform,
  own: {
    ears: () => { readonly maker: string; readonly model: string } | undefined
    write: () => Write | undefined
    failed: (error: unknown) => string
    /** One of the desktop's own is wanted again. */
    leave?: () => void
  },
): DictationPlatform {
  const sessions = new Map<number, Session>()
  let count = 0

  const tell = (session: Session, event?: DictationEvent) => {
    if (event) session.events.push(event)
    session.wake?.()
  }

  const end = (id: number) => {
    const session = sessions.get(id)

    if (!session) return
    sessions.delete(id)
    session.over = true
    session.quit.abort()
    tell(session)
  }

  return {
    ...dictation,
    state: async () => {
      const state = await dictation.state()

      // A maker is sent one whole recording and needs nothing on this computer.
      return own.ears()
        ? { ...state, source: "own", local: { state: "ready" }, turn: { ...state.turn, local: { state: "ready" } } }
        : state
    },
    choose(source) {
      own.leave?.()

      return dictation.choose(source)
    },
    async start(turn) {
      if (!own.ears()) return dictation.start(turn)
      const id = --count
      sessions.set(id, { sound: [], events: [], over: false, quit: new AbortController() })

      return id
    },
    async hear(id, samples) {
      if (id >= 0) return dictation.hear(id, samples)
      const session = sessions.get(id)

      if (!session) return
      session.sound.push(samples)

      if (!session.events.length && speaks(samples)) tell(session, { type: "words", settled: "", live: "" })
    },
    async finish(id) {
      if (id >= 0) return dictation.finish(id)
      const session = sessions.get(id)
      const choice = own.ears()

      if (!session) return
      const write = own.write()

      if (!choice || !write) return end(id)
      await write({ ...choice, payload: wav(session.sound) }, { signal: session.quit.signal }).then(
        ({ text }) => tell(session, { type: "done", text }),
        (error: unknown) => session.quit.signal.aborted || tell(session, { type: "error", message: own.failed(error) }),
      )
    },
    async cancel(id) {
      if (id >= 0) return dictation.cancel(id)
      end(id)
    },
    async next(id) {
      if (id >= 0) return dictation.next(id)
      const session = sessions.get(id)

      if (!session) return

      while (!session.events.length && !session.over) await new Promise<void>((resolve) => (session.wake = resolve))
      const event = session.over ? undefined : session.events.shift()

      if (event && event.type !== "words") sessions.delete(id)

      return event
    },
  }
}
