export * as SessionHarness from "./service.js"

import fs from "node:fs/promises"
import path from "node:path"
import { Context, Effect, Layer, Schema } from "effect"
import { Global } from "@opencode/util/global"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { AbsolutePath } from "@opencode/schema/schema"
import { Location } from "@opencode/schema/location"
import type { Session } from "@opencode/schema/session"
import { SessionTransfer } from "../transfer.js"
import { ClaudeHarness } from "./claude.js"
import { CodexHarness } from "./codex.js"
import { Harness } from "./harness.js"
import { HarnessConvert } from "./convert.js"

/** Transcripts larger than this are someone's monster session; skip rather than slurp. */
const MAX_BYTES = 64 * 1024 * 1024

export interface ScanInput {
  /** Defaults to rho's user home (the real machine home outside tests). */
  readonly home?: string
  readonly now?: number
}

export interface ScanResult {
  readonly sessions: Harness.Summary[]
  readonly offer: { readonly pending: boolean }
}

export interface ImportInput {
  readonly home?: string
  /** Summary ids (`claude:<session>`, `codex:<session>`). Undefined imports everything found. */
  readonly ids?: readonly string[]
  readonly now?: number
}

export interface Imported {
  readonly sessionID: Session.ID
  readonly source: Harness.Summary
}

export interface Skipped {
  readonly source: Harness.Summary
  readonly reason: "already-imported"
}

export interface Failed {
  readonly source: Harness.Summary
  readonly error: string
}

export interface ImportReport {
  readonly imported: Imported[]
  readonly skipped: Skipped[]
  readonly failed: Failed[]
}

export class UnknownSessionError extends Schema.TaggedError<UnknownSessionError>()("SessionHarness.UnknownSession", {
  ids: Schema.Array(Schema.String),
}) {}

export class ScanError extends Schema.TaggedError<ScanError>()("SessionHarness.ScanError", {
  message: Schema.String,
}) {}

export interface Interface {
  readonly scan: (input?: ScanInput) => Effect.Effect<ScanResult, Error>
  readonly import: (input?: ImportInput) => Effect.Effect<ImportReport, UnknownSessionError | Error>
  readonly settleOffer: (input: {
    home?: string
    outcome: "imported" | "dismissed"
  }) => Effect.Effect<void, Error>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/SessionHarness") {}

/** The first-run offer is per user home, recorded in rho's own state — never in the harnesses' folders. */
interface Marker {
  [home: string]: { settledAt: number; outcome: "imported" | "dismissed" }
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const transfer = yield* SessionTransfer.Service
    const markerFile = path.join(Global.Path.state, "harness-import.json")

    const readMarker = Effect.promise(
      async (): Promise<Marker> => {
        try {
          const text = await fs.readFile(markerFile, "utf8")
          const parsed: unknown = JSON.parse(text)
          return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Marker) : {}
        } catch {
          return {}
        }
      },
    )

    const writeMarker = (marker: Marker) =>
      Effect.tryPromise({
        try: async () => {
          await fs.mkdir(path.dirname(markerFile), { recursive: true })
          const tmp = `${markerFile}.${process.pid}.tmp`
          await fs.writeFile(tmp, JSON.stringify(marker, null, 2))
          await fs.rename(tmp, markerFile)
        },
        catch: (cause) => new Error(`Failed to record the import offer: ${cause}`),
      })

    /** Codex keeps prompt history in history.jsonl next to sessions/; the last text titles a rollout. */
    const codexTitles = async (sessionsRoot: string) => {
      const titles = new Map<string, string>()
      const text = await fs.readFile(path.join(path.dirname(sessionsRoot), "history.jsonl"), "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return ""
        throw error
      })
      for (const line of Harness.lines(text)) {
        if (typeof line.session_id === "string" && typeof line.text === "string") titles.set(line.session_id, line.text)
      }
      return titles
    }

    const jsonlFiles = async (root: string, depth = Number.POSITIVE_INFINITY): Promise<string[]> => {
      const found: string[] = []
      const walk = async (dir: string, remaining: number) => {
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") {
            if (dir === root) return []
            throw error
          }
          throw error
        })
        for (const entry of entries) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory() && remaining > 0) await walk(full, remaining - 1)
          else if (entry.isFile() && entry.name.endsWith(".jsonl")) found.push(full)
        }
      }
      await walk(root, depth)
      return found
    }

    interface Found {
      summary: Harness.Summary
      parsed: Harness.Transcript
    }

    const collect = (home: string, now: number) =>
      Effect.tryPromise({
        try: async (): Promise<Found[]> => {
          const roots = Harness.roots(home)
          const titles = await codexTitles(roots.codex)
          const out: Found[] = []
          for (const harness of ["claude", "codex"] as const) {
            for (const file of await jsonlFiles(roots[harness], harness === "claude" ? 1 : Number.POSITIVE_INFINITY)) {
              try {
                const stat = await fs.stat(file)
                if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) continue
                const text = await fs.readFile(file, "utf8")
                const parsed = harness === "claude" ? ClaudeHarness.parse(text) : CodexHarness.parse(text)
                if (!parsed || parsed.messages.length === 0) continue
                // A rollout without user messages takes its title from Codex's own history index.
                const historyTitle = parsed.title === undefined ? titles.get(parsed.externalID) : undefined
                const trimmed = historyTitle === undefined ? undefined : Harness.titleFrom(historyTitle)
                const titled = trimmed === undefined ? parsed : { ...parsed, title: trimmed }
                out.push({
                  summary: Harness.summarize(titled, { file, mtimeMs: stat.mtimeMs, sizeBytes: stat.size }, now),
                  parsed: titled,
                })
              } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
                throw error
              }
            }
          }
          const canonical = new Map<string, Found>()
          for (const entry of out) {
            const previous = canonical.get(entry.summary.id)
            if (
              !previous ||
              entry.parsed.messages.length > previous.parsed.messages.length ||
              (entry.parsed.messages.length === previous.parsed.messages.length &&
                entry.summary.updatedAt > previous.summary.updatedAt)
            )
              canonical.set(entry.summary.id, entry)
          }
          return [...canonical.values()].sort((a, b) => b.summary.updatedAt - a.summary.updatedAt)
        },
        catch: (cause) => new Error(`Failed to scan harness sessions: ${cause instanceof Error ? cause.message : String(cause)}`),
      })

    const scan = Effect.fn("SessionHarness.scan")(function* (input: ScanInput = {}) {
      const home = input.home ?? Global.Path.home
      const now = input.now ?? Date.now()
      const found = yield* collect(home, now)
      const marker = yield* readMarker
      return {
        sessions: found.map((entry) => entry.summary),
        offer: { pending: found.length > 0 && marker[path.resolve(home)] === undefined },
      }
    })

    const importSessions = Effect.fn("SessionHarness.import")(function* (input: ImportInput = {}) {
      const home = input.home ?? Global.Path.home
      const now = input.now ?? Date.now()
      const found = yield* collect(home, now)
      const wanted =
        input.ids === undefined ? found : input.ids.map((id) => found.find((entry) => entry.summary.id === id))
      const missing = input.ids === undefined ? [] : input.ids.filter((id, index) => wanted[index] === undefined)
      if (missing.length > 0) return yield* new UnknownSessionError({ ids: missing })
      const report: ImportReport = { imported: [], skipped: [], failed: [] }
      for (const entry of wanted) {
        if (!entry) continue
        const { summary, parsed } = entry
        const directory = parsed.project !== undefined && path.isAbsolute(parsed.project) ? parsed.project : path.dirname(summary.file)
        const location = Location.Ref.make({ directory: AbsolutePath.make(directory) })
        const data = HarnessConvert.toTransferData(parsed, location, {
          file: summary.file,
          live: Harness.isLive(summary.updatedAt, now),
          lastActiveAt: summary.updatedAt,
          importedAt: now,
        })
        const imported = yield* transfer.import({ data, location }).pipe(
          Effect.map((info) => ({ ok: true as const, info })),
          Effect.catchTags({
            "SessionTransfer.ImportConflictError": () => Effect.succeed({ ok: false as const, reason: "already-imported" as const }),
          }),
          Effect.catch((error) => Effect.succeed({ ok: false as const, error: String(error) })),
        )
        if (imported.ok) report.imported.push({ sessionID: imported.info.id, source: summary })
        else if ("reason" in imported) report.skipped.push({ source: summary, reason: imported.reason })
        else report.failed.push({ source: summary, error: imported.error })
      }
      return report
    })

    const settleOffer = Effect.fn("SessionHarness.settleOffer")(function* (input: {
      home?: string
      outcome: "imported" | "dismissed"
    }) {
      const home = input.home ?? Global.Path.home
      const marker = yield* readMarker
      marker[path.resolve(home)] = { settledAt: Date.now(), outcome: input.outcome }
      yield* writeMarker(marker)
    })

    return Service.of({ scan, import: importSessions, settleOffer })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionTransfer.node],
})
