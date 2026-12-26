import { join } from "node:path"
import shipped from "../turn.json" with { type: "json" }
import { checkFile } from "./config"
import { ensureFiles, filesPresent } from "./download"
import type { DictationStatus } from "./dictation-kit"
import type { EngineProcess } from "./kit"
import { turnSettings, type TurnSettings } from "./turning"

export type TurnEvent = { type: "speech"; speaking: boolean } | { type: "done" } | { type: "error"; message: string }
export type TurnSession = { write(samples: Float32Array): void; finish(): void; cancel(): void }

export function loadTurnConfig(raw: typeof shipped = shipped) {
  if (!raw.licences.includes(raw.model.licence) || raw.model.licence !== "MIT")
    throw new Error("the turn model's licence is not one we have read")

  return {
    credit: raw.credit,
    idleMinutes: raw.idleMinutes,
    defaults: turnSettings({ defaults: raw.defaults }, raw.defaults),
    model: { id: raw.model.id, source: raw.model.source, file: checkFile(raw.model.file, "turn model") },
  }
}

export type TurnConfig = ReturnType<typeof loadTurnConfig>

/** Silero in its own process, independent of the chosen hearing and speaking providers. */
export function createTurnKit(options: {
  config: TurnConfig
  dir: string
  engine: () => EngineProcess
  unavailable?: () => string | null
  fetch?: typeof fetch
}) {
  const file = options.config.model.file
  let child: EngineProcess | undefined
  let session: { id: number; on: (event: TurnEvent) => void } | undefined
  let download: { abort: AbortController; done: number; settled: Promise<void> } | undefined
  let failure: string | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let count = 0

  const status = (): DictationStatus => {
    const reason = options.unavailable?.()
    if (reason) return { state: "unavailable", reason }
    if (download) return { state: "downloading", done: download.done, total: file.bytes }
    if (failure) return { state: "error", reason: failure }

    return filesPresent([file], options.dir) ? { state: "ready" } : { state: "needs_download", bytes: file.bytes }
  }
  const close = () => {
    clearTimeout(idle)
    const process = child
    child = undefined
    process?.kill()
  }
  const end = (event?: TurnEvent) => {
    const ended = session
    session = undefined
    clearTimeout(idle)
    idle = setTimeout(close, options.config.idleMinutes * 60_000)
    idle.unref?.()
    if (event) ended?.on(event)
  }
  const engine = () => {
    if (child) return child
    const started = options.engine()
    child = started
    started.onMessage((raw) => {
      // SAFETY: turn-child.ts emits only this process-local message contract.
      const message = raw as (TurnEvent & { id?: number }) | { type: "ready"; id?: undefined }
      if (message.type === "ready" || (message.id !== undefined && message.id !== session?.id)) return
      if (message.type === "speech") return session?.on(message)
      end(message)
      if (message.type === "error" && message.id === undefined) close()
    })
    started.onExit(() => {
      if (child !== started) return
      child = undefined
      end({ type: "error", message: "Voice detection stopped. Start the call again." })
    })
    started.post({ type: "load", model: join(options.dir, file.name) })

    return started
  }

  return {
    status,
    close,
    download() {
      if (status().state === "unavailable" || status().state === "ready") return Promise.resolve()
      if (download) return download.settled
      failure = undefined
      const abort = new AbortController()
      const settled = ensureFiles([file], options.dir, {
        signal: abort.signal,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        onProgress: (done) => {
          if (download?.abort === abort) download.done = done
        },
      })
        .catch((error: unknown) => {
          if (!abort.signal.aborted) failure = error instanceof Error ? error.message : String(error)
        })
        .finally(() => {
          if (download?.abort === abort) download = undefined
        })
      download = { abort, done: 0, settled }

      return settled
    },
    cancelDownload() {
      download?.abort.abort()
      download = undefined
    },
    start(on: (event: TurnEvent) => void, settings?: TurnSettings): TurnSession {
      if (status().state !== "ready") throw new Error("Voice detection is not downloaded yet.")
      const id = ++count
      const process = engine()
      if (session) process.post({ type: "cancel", id: session.id })
      clearTimeout(idle)
      session = { id, on }
      process.post({ type: "start", id, settings: turnSettings(options.config, settings ?? options.config.defaults) })
      const send = (message: object) => {
        if (session?.id === id) child?.post({ ...message, id })
      }

      return {
        write: (samples) => send({ type: "hear", samples }),
        finish: () => send({ type: "finish" }),
        cancel() {
          send({ type: "cancel" })
          if (session?.id === id) end()
        },
      }
    },
  }
}
