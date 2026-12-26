/**
 * Silero turn detection in its own utility process. The recognizer and speaker stay independent:
 *   in:  load {model} · start {id, settings} · hear {id, samples} · finish {id} · cancel {id}
 *   out: ready · speech {id, speaking} · done {id} · error {id?, message}
 */
import { createRequire } from "node:module"
import { createTurnDetection, sileroConfig, type SileroDetector, type TurnSettings } from "./turning"

type Sherpa = { Vad: new (config: unknown, bufferSizeInSeconds: number) => SileroDetector }
type Message =
  | { type: "load"; model: string }
  | { type: "start"; id: number; settings: TurnSettings }
  | { type: "hear"; id: number; samples: Float32Array }
  | { type: "finish" | "cancel"; id: number }

// SAFETY: this file only runs as an Electron utility process, where parentPort is always there.
const port = (
  process as unknown as {
    parentPort: {
      postMessage(message: unknown): void
      on(event: "message", listener: (event: { data: Message }) => void): void
    }
  }
).parentPort

let model = ""
let current: { id: number; hear(samples: Float32Array): void; finish(): void; reset(): void } | undefined

function guarded(id: number | undefined, run: () => void) {
  try {
    run()
  } catch (error) {
    port.postMessage({ type: "error", id, message: error instanceof Error ? error.message : String(error) })
  }
}

port.on("message", ({ data: message }) =>
  guarded("id" in message ? message.id : undefined, () => {
    if (message.type === "load") {
      model = message.model
      port.postMessage({ type: "ready" })
      return
    }

    if (message.type === "start") {
      current?.reset()
      const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as Sherpa
      const detector = new sherpa.Vad(sileroConfig(model, message.settings), 60)
      const session = { id: message.id }
      const turn = createTurnDetection(detector, (speaking) => {
        if (current?.id !== session.id) return
        port.postMessage({ type: "speech", id: session.id, speaking })
        if (speaking) return
        current = undefined
        port.postMessage({ type: "done", id: session.id })
      })
      current = { id: session.id, hear: turn.hear, finish: turn.finish, reset: turn.reset }
      return
    }

    if (current?.id !== message.id) return
    const session = current
    if (message.type === "hear") return session.hear(message.samples)
    if (message.type === "finish") return session.finish()
    session.reset()
    current = undefined
  }),
)
