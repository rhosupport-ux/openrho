/**
 * Dictation on this computer: fetches the speech model once (checked, see download.ts), runs it in its own process, and
 * ends that process when nobody has dictated for a while. What it needs is data: dictation.json beside this package.
 */
import { join } from "node:path"
import shipped from "../dictation.json" with { type: "json" }
import { checkFile, type PocketFile } from "./config"
import { ensureFiles, filesPresent } from "./download"
import type { EngineProcess } from "./kit"
import type { Words } from "./listening"

export type DictationConfig = {
  credit: string
  idleMinutes: number
  model: {
    id: string
    type: string
    numThreads: number
    files: Record<"encoder" | "decoder" | "joiner" | "tokens", PocketFile>
  }
}

export type DictationStatus =
  | { state: "unavailable" | "error"; reason: string }
  | { state: "needs_download"; bytes: number }
  | { state: "downloading"; done: number; total: number }
  | { state: "ready" }

export type DictationEvent =
  | ({ type: "words" } & Words)
  | { type: "done"; text: string }
  | { type: "error"; message: string }

/** One dictation. `write` takes 16 kHz mono sound; after `finish` one `done` (or `error`) follows. */
export type DictationSession = { write(samples: Float32Array): void; finish(): void; cancel(): void }

export type DictationKit = ReturnType<typeof createDictationKit>

/** The shipped config, refused whole when a file is not pinned or the model's licence is not one we have read. */
export function loadDictationConfig(raw: typeof shipped = shipped): DictationConfig {
  if (!raw.licences.includes(raw.model.licence))
    throw new Error("the dictation model's licence is not one we have read")
  const files = raw.model.files

  return {
    credit: raw.credit,
    idleMinutes: raw.idleMinutes,
    model: {
      ...raw.model,
      files: {
        encoder: checkFile(files.encoder, "encoder"),
        decoder: checkFile(files.decoder, "decoder"),
        joiner: checkFile(files.joiner, "joiner"),
        tokens: checkFile(files.tokens, "tokens"),
      },
    },
  }
}

export function createDictationKit(options: {
  config: DictationConfig
  dir: string
  engine: () => EngineProcess
  unavailable?: () => string | null
  fetch?: typeof fetch
}) {
  const model = options.config.model
  const files = Object.values(model.files)
  let child: EngineProcess | undefined
  let session: { id: number; on: (event: DictationEvent) => void } | undefined
  let download: { abort: AbortController; done: number; settled: Promise<void> } | undefined
  let failure: string | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let count = 0

  const status = (): DictationStatus => {
    const reason = options.unavailable?.()
    const total = files.reduce((sum, file) => sum + file.bytes, 0)

    if (reason) return { state: "unavailable", reason }

    if (download) return { state: "downloading", done: download.done, total }

    if (failure) return { state: "error", reason: failure }

    return filesPresent(files, options.dir) ? { state: "ready" } : { state: "needs_download", bytes: total }
  }

  const end = (event?: DictationEvent) => {
    const ended = session
    session = undefined
    clearTimeout(idle)
    idle = setTimeout(close, options.config.idleMinutes * 60_000)
    // Waiting to close the engine must not keep the app (or a test) alive.
    idle.unref?.()

    if (event) ended?.on(event)
  }

  const close = () => {
    clearTimeout(idle)
    const process = child
    child = undefined
    process?.kill()
  }

  const engine = () => {
    if (child) return child
    const started = options.engine()
    child = started
    started.onMessage((raw) => {
      // SAFETY: the other end is dictation-child.ts, which sends these shapes only.
      const message = raw as (DictationEvent & { id?: number }) | { type: "ready"; id?: undefined }

      if (message.type === "ready" || (message.id !== undefined && message.id !== session?.id)) return

      if (message.type === "words") return session?.on(message)
      end(message)

      // It could not load: a new process is started next time.
      if (message.type === "error" && message.id === undefined) close()
    })
    started.onExit(() => {
      if (child !== started) return
      child = undefined
      end({ type: "error", message: "Dictation stopped working. Press the microphone to start it again." })
    })
    started.post({
      type: "load",
      files: Object.fromEntries(Object.entries(model.files).map(([key, file]) => [key, join(options.dir, file.name)])),
      model: model.type,
      numThreads: model.numThreads,
    })

    return started
  }

  return {
    status,
    close,
    /** Fetches the model, or joins the fetch already running. A cancelled one resolves and continues next time. */
    download() {
      if (status().state === "unavailable" || status().state === "ready") return Promise.resolve()

      if (download) return download.settled
      failure = undefined
      const abort = new AbortController()
      const settled = ensureFiles(files, options.dir, {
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
    /** Starts listening. Sound written while the engine loads is kept and read once it is up. */
    start(on: (event: DictationEvent) => void): DictationSession {
      if (status().state !== "ready") throw new Error("Dictation is not downloaded yet.")
      const id = ++count
      const process = engine()

      if (session) process.post({ type: "cancel", id: session.id })
      clearTimeout(idle)
      session = { id, on }
      process.post({ type: "start", id })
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
