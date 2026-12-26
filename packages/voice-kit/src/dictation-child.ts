/**
 * The dictation engine process, started like the voice engine (engine-child.ts) and spoken to with messages only:
 *   in:  load {files, type, numThreads} · start {id} · hear {id, samples} · finish {id} · cancel {id}
 *   out: ready · words {id, settled, live} · done {id, text} · error {id?, message}
 * `samples` is 16 kHz mono. Nothing heard is written anywhere or kept after its dictation ends.
 */
import { createRequire } from "node:module"
import { createListening } from "./listening"

type Stream = { acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void }
type Recognizer = {
  createStream(): Stream
  decode(stream: Stream): void
  getResult(stream: Stream): { text: string; timestamps?: number[] }
}
type Sherpa = { OfflineRecognizer: new (config: unknown) => Recognizer }
export type DictationMessage =
  | {
      type: "load"
      files: Record<"encoder" | "decoder" | "joiner" | "tokens", string>
      model: string
      numThreads: number
    }
  | { type: "start" | "finish" | "cancel"; id: number }
  | { type: "hear"; id: number; samples: Float32Array }

// SAFETY: this file only runs as an Electron utility process, where parentPort is always there.
const port = (
  process as unknown as {
    parentPort: {
      postMessage(message: unknown): void
      on(event: "message", listener: (event: { data: DictationMessage }) => void): void
    }
  }
).parentPort

let recognizer: Recognizer | undefined
let current:
  | { id: number; listening: ReturnType<typeof createListening>; timer?: ReturnType<typeof setTimeout> }
  | undefined

const read = (samples: Float32Array) => {
  const stream = recognizer!.createStream()
  stream.acceptWaveform({ samples, sampleRate: 16_000 })
  recognizer!.decode(stream)
  const result = recognizer!.getResult(stream)

  return { text: result.text.trim(), lastWord: result.timestamps?.at(-1) }
}

function load(message: Extract<DictationMessage, { type: "load" }>) {
  const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as Sherpa
  const { tokens, ...transducer } = message.files
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: {
      transducer,
      tokens,
      modelType: message.model,
      numThreads: message.numThreads,
      provider: "cpu",
      debug: 0,
    },
  })
  port.postMessage({ type: "ready" })
}

// The next read waits as long as the last one took, so a slow computer shows words in bigger steps and never falls
// behind: sound that arrived meanwhile is read together.
function readSoon(session: NonNullable<typeof current>, wait: number) {
  session.timer ??= setTimeout(() => {
    session.timer = undefined
    const started = performance.now()
    guarded(session.id, () => {
      if (session.listening.read()) port.postMessage({ type: "words", id: session.id, ...session.listening.words() })
    })
    resting = performance.now() - started
  }, wait)
}

let resting = 0

function guarded(id: number | undefined, run: () => void) {
  try {
    run()
  } catch (error) {
    port.postMessage({ type: "error", id, message: error instanceof Error ? error.message : String(error) })
  }
}

port.on("message", ({ data: message }) =>
  guarded("id" in message ? message.id : undefined, () => {
    if (message.type === "load") return load(message)

    if (message.type === "start") {
      clearTimeout(current?.timer)
      current = { id: message.id, listening: createListening(read) }

      return
    }

    if (current?.id !== message.id) return
    const session = current

    if (message.type === "hear") {
      if (session.listening.hear(message.samples)) readSoon(session, resting)

      return
    }

    clearTimeout(session.timer)
    current = undefined

    if (message.type === "finish") port.postMessage({ type: "done", id: session.id, text: session.listening.finish() })
  }),
)
