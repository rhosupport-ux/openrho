/**
 * The ear on this computer: the small sherpa-onnx keyword model in its own process. It is started only when the switch
 * is on and nothing else holds the microphone, and it is stopped the moment either changes. Nothing heard is written
 * anywhere; only the moment a keyword is heard is reported.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import shipped from "../kws.json" with { type: "json" }
import { checkFile, type PocketFile } from "./config"
import { ensureFiles, filesPresent } from "./download"
import { keywordLines, parseTokens } from "./keywords"
import type { EngineProcess } from "./kit"
import type { KwsMessage } from "./kws-protocol"

export type KwsKeyword = { display: string; tokens: string[] }

export type KwsConfig = {
  credit: string
  score: number
  threshold: number
  model: {
    id: string
    licence: string
    source: string
    numThreads: number
    files: Record<"encoder" | "decoder" | "joiner" | "tokens", PocketFile>
  }
  keywords: KwsKeyword[]
}

export type KwsStatus =
  | { state: "unavailable" | "error"; reason: string }
  | { state: "needs_download"; bytes: number }
  | { state: "downloading"; done: number; total: number }
  | { state: "loading" }
  | { state: "listening" }
  | { state: "ready" }

export type KwsEvent = { type: "heard"; keyword: string } | { type: "error"; message: string }

/** The shipped config, refused whole when a file is not pinned or the model's licence is not one we have read. */
export function loadKwsConfig(raw: typeof shipped = shipped): KwsConfig {
  if (!raw.licences.includes(raw.model.licence) || raw.model.licence !== "Apache-2.0")
    throw new Error("the keyword model's licence is not one we have read")
  if (!Array.isArray(raw.keywords) || !raw.keywords.length) throw new Error("the ear needs at least one keyword")
  if (!Number.isSafeInteger(raw.model.numThreads) || raw.model.numThreads < 1)
    throw new Error("the ear needs a whole number of threads")
  if (!Number.isFinite(raw.score) || !Number.isFinite(raw.threshold) || raw.threshold <= 0 || raw.threshold >= 1)
    throw new Error("the ear needs a score and a threshold between 0 and 1")

  const files = raw.model.files

  return {
    credit: raw.credit,
    score: raw.score,
    threshold: raw.threshold,
    model: {
      id: raw.model.id,
      licence: raw.model.licence,
      source: raw.model.source,
      numThreads: raw.model.numThreads,
      files: {
        encoder: checkFile(files.encoder, "encoder"),
        decoder: checkFile(files.decoder, "decoder"),
        joiner: checkFile(files.joiner, "joiner"),
        tokens: checkFile(files.tokens, "tokens"),
      },
    },
    keywords: raw.keywords.map((keyword) => ({
      display: keyword.display,
      tokens: [...keyword.tokens],
    })),
  }
}

export type KwsKit = ReturnType<typeof createKwsKit>

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createKwsKit(options: {
  config: KwsConfig
  dir: string
  engine: () => EngineProcess
  unavailable?: () => string | null
  fetch?: typeof fetch
}) {
  const model = options.config.model
  const files = Object.values(model.files)
  const total = files.reduce((sum, file) => sum + file.bytes, 0)
  const listeners = new Set<(status: KwsStatus) => void>()

  let child: EngineProcess | undefined
  let loaded = false
  let session: { id: number; on: (event: KwsEvent) => void } | undefined
  let listening = false
  let download: { abort: AbortController; done: number; settled: Promise<void> } | undefined
  let failure: string | undefined
  let pending: { resolve: () => void; reject: (error: Error) => void } | undefined
  let count = 0
  // Bumped by stop and close: a listen begun before it may not start the engine once the model has landed.
  let generation = 0
  // Sound that arrived while the model loaded, at most the last second of it.
  let early: Float32Array[] = []
  let earlySamples = 0

  const status = (): KwsStatus => {
    const reason = options.unavailable?.()

    if (reason) return { state: "unavailable", reason }
    if (download) return { state: "downloading", done: download.done, total }
    if (failure) return { state: "error", reason: failure }
    if (child) return listening ? { state: "listening" } : { state: "loading" }

    return filesPresent(files, options.dir) ? { state: "ready" } : { state: "needs_download", bytes: total }
  }

  const notify = () => {
    const next = status()

    for (const listener of listeners) listener(next)
  }

  const downloadModel = (): Promise<void> => {
    if (status().state === "unavailable" || status().state === "ready" || status().state === "listening")
      return Promise.resolve()

    if (download) return download.settled
    failure = undefined
    const abort = new AbortController()
    const settled = ensureFiles(files, options.dir, {
      signal: abort.signal,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      onProgress: (done) => {
        if (download?.abort !== abort) return

        download.done = done
        notify()
      },
    })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) failure = message(error)
      })
      .finally(() => {
        if (download?.abort === abort) download = undefined
        notify()
      })
    download = { abort, done: 0, settled }
    notify()

    return settled
  }

  const stopChild = () => {
    const process = child
    child = undefined
    loaded = false
    listening = false
    early = []
    earlySamples = 0
    process?.kill()
  }

  const begin = (id: number) => {
    if (!child || !loaded || session?.id !== id) return
    child.post({ type: "start", id })
    listening = true
    early.forEach((samples) => child?.post({ type: "hear", id, samples }))
    early = []
    earlySamples = 0
    pending?.resolve()
    pending = undefined
    notify()
  }

  const engine = () => {
    if (child) return child
    const tokensPath = join(options.dir, model.files.tokens.name)
    const keywordsPath = join(options.dir, "keywords.txt")
    const words = keywordLines(parseTokens(readFileSync(tokensPath, "utf8")), options.config.keywords)
    writeFileSync(keywordsPath, `${words.join("\n")}\n`)

    const started = options.engine()
    child = started
    loaded = false
    started.onMessage((raw) => {
      const next = raw as
        | (KwsMessage & { keyword?: string })
        | { type: "heard"; id: number; keyword: string }
        | { type: "ready" }
        | { type: "error"; id?: number; message: string }
      if (next.type === "ready") {
        loaded = true
        if (session) begin(session.id)
        notify()
        return
      }

      if (next.type === "heard") {
        if (session && next.id === session.id) session.on({ type: "heard", keyword: next.keyword })
        return
      }

      if (next.type !== "error") return
      if (next.id !== undefined) {
        if (next.id === session?.id) session.on({ type: "error", message: next.message })
        return
      }

      failure = next.message
      pending?.reject(new Error(next.message))
      pending = undefined
      session = undefined
      stopChild()
      notify()
    })
    started.onExit((code, stderr) => {
      if (child !== started) return
      child = undefined
      loaded = false
      listening = false
      const last = stderr.trim().split("\n").pop()
      const reason = `the ear stopped (exit ${code ?? "signal"})${last ? `: ${last}` : ""}`
      failure = reason
      pending?.reject(new Error(reason))
      pending = undefined
      session?.on({ type: "error", message: reason })
      session = undefined
      notify()
    })
    started.post({
      type: "load",
      files: {
        encoder: join(options.dir, model.files.encoder.name),
        decoder: join(options.dir, model.files.decoder.name),
        joiner: join(options.dir, model.files.joiner.name),
        tokens: tokensPath,
      },
      keywords: keywordsPath,
      numThreads: model.numThreads,
      score: options.config.score,
      threshold: options.config.threshold,
    })

    return started
  }

  const listen = async (on: (event: KwsEvent) => void): Promise<void> => {
    const now = status()
    if (now.state === "unavailable") throw new Error(now.reason)
    failure = undefined
    const mine = ++generation
    await downloadModel()
    // Stopped while the model was fetched: the ear is paused, so the engine does not start.
    if (mine !== generation) return
    if (failure) throw new Error(failure)
    if (!filesPresent(files, options.dir)) throw new Error("the ear is not downloaded yet")

    const id = ++count
    session = { id, on }
    listening = false
    notify()

    try {
      await new Promise<void>((resolve, reject) => {
        pending = { resolve, reject }
        if (child && loaded) return begin(id)
        engine()
      })
    } catch (error) {
      if (session?.id === id) session = undefined
      pending = undefined
      stopChild()
      throw error
    }
  }

  return {
    status,
    onStatus(listener: (status: KwsStatus) => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    download: downloadModel,
    cancelDownload() {
      download?.abort.abort()
      download = undefined
      notify()
    },
    listen,
    /** Sound is 16 kHz mono. Sound that arrives before the model is up waits in a short buffer. */
    hear(samples: Float32Array) {
      if (!session) return
      if (!listening) {
        early.push(samples)
        earlySamples += samples.length
        while (early.length > 1 && earlySamples > 16_000) earlySamples -= early.shift()!.length
        return
      }
      child?.post({ type: "hear", id: session.id, samples })
    },
    /** Stops listening and ends the process. The model stays on disk for next time. */
    stop() {
      generation += 1
      const ended = session
      session = undefined
      listening = false
      early = []
      earlySamples = 0
      if (ended && child) child.post({ type: "stop", id: ended.id })
      pending?.reject(new Error("the ear stopped"))
      pending = undefined
      stopChild()
      notify()
    },
    close() {
      generation += 1
      download?.abort.abort()
      download = undefined
      const ended = session
      session = undefined
      listening = false
      early = []
      earlySamples = 0
      if (ended && child) child.post({ type: "stop", id: ended.id })
      pending?.reject(new Error("the ear stopped"))
      pending = undefined
      stopChild()
      notify()
    },
  }
}
