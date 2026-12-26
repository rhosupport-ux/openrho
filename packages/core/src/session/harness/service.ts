export * as SessionHarness from "./service.js"

import fs from "node:fs/promises"
import path from "node:path"
import { Clock, Context, Effect, Layer, Schema, Scope, Semaphore, Stream } from "effect"
import { Global } from "@openrho/util/global"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { AbsolutePath } from "@openrho/schema/schema"
import { Location } from "@openrho/schema/location"
import { SessionEvent } from "@openrho/schema/session-event"
import { Bus } from "../../bus.js"
import { EnvSecret } from "../../env-secret.js"
import { Git } from "../../git.js"
import { SessionMemory } from "../../rho/memory.js"
import { Session } from "../../session.js"
import { ClaudeUsage } from "../../plugin/provider/claude-agent/claude/usage.js"
import { SessionTransfer } from "../transfer.js"
import { ClaudeHarness } from "./claude.js"
import { CodexHarness } from "./codex.js"
import { GoOn } from "./go-on.js"
import { Harness } from "./harness.js"
import { HarnessLive } from "./live.js"
import { HarnessConvert } from "./convert.js"
import { Programs } from "./programs.js"

/** Transcripts larger than this are someone's monster session; skip rather than slurp. */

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
  /** The chat it already is. */
  readonly sessionID: Session.ID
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

/** Taking in new and grown chats by itself, for a person who switched that on. A yes to the offer alone is one time. */
export interface Intake {
  /** The person said yes: without that nothing is ever read by itself. */
  readonly agreed: boolean
  readonly on: boolean
  readonly lookedAt?: number
}

export interface LiveResult {
  readonly agents: HarnessLive.Agent[]
  readonly plans: HarnessLive.PlanWindow[]
}

export class UnknownSessionError extends Schema.TaggedError<UnknownSessionError>()("SessionHarness.UnknownSession", {
  ids: Schema.Array(Schema.String),
}) {}

export class ScanError extends Schema.TaggedError<ScanError>()("SessionHarness.ScanError", {
  message: Schema.String,
}) {}

export interface Program {
  readonly id: Programs.ID
  readonly name: string
  readonly path: string
}

export interface Interface {
  readonly scan: (input?: ScanInput) => Effect.Effect<ScanResult, Error>
  /** Who is working on this computer now, and what is left of their plans. */
  readonly live: (input?: ScanInput) => Effect.Effect<LiveResult, Error>
  readonly import: (input?: ImportInput) => Effect.Effect<ImportReport, UnknownSessionError | Error>
  readonly settleOffer: (input: { home?: string; outcome: "imported" | "dismissed" }) => Effect.Effect<void, Error>
  /** How taking in stands for this home; with `on`, switches it. */
  readonly intake: (input?: { home?: string; on?: boolean }) => Effect.Effect<Intake, Error>
  /** One look: brings over what is new or has grown since the yes. Nothing without the yes, or switched off. */
  readonly look: (input?: ScanInput) => Effect.Effect<{ readonly taken: Session.ID[] }, Error>
  /** The other programs installed on this computer, by name and path. Nothing is run to ask a version. */
  readonly programs: () => Effect.Effect<readonly Program[], Error>
  /** Writes what a chat holds into OpenRho's own data folder and returns where the file is. */
  readonly handover: (sessionID: Session.ID) => Effect.Effect<{ readonly path: string }, Session.NotFoundError | Error>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SessionHarness") {}

const MAX_HISTORY_BYTES = 8 * 1024 * 1024

/** The first-run offer is per user home, recorded in rho's own state — never in the harnesses' folders. */
interface Marker {
  [home: string]: { settledAt: number; outcome: "imported" | "dismissed" }
}

/** What was read already, per home: a file is read again only when its time or size changed. */
interface Seen {
  [home: string]: { on?: boolean; since?: number; lookedAt?: number; files: Record<string, string>; removed: string[] }
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const transfer = yield* SessionTransfer.Service
    const sessions = yield* Session.Service
    const git = yield* Git.Service
    const envSecrets = yield* EnvSecret.Service
    const global = yield* Global.Service
    const bus = yield* Bus.Service
    const memory = yield* SessionMemory.Service
    const scope = yield* Scope.Scope
    const handovers = path.join(global.data, "handover")
    const markerFile = path.join(Global.Path.state, "harness-import.json")

    const readMarker = Effect.promise(async (): Promise<Marker> => {
      try {
        const text = await fs.readFile(markerFile, "utf8")
        const parsed: unknown = JSON.parse(text)
        return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Marker) : {}
      } catch {
        return {}
      }
    })

    const seenFile = path.join(Global.Path.state, "harness-intake.json")
    const one = Semaphore.makeUnsafe(1)
    const readSeen = Effect.promise(async (): Promise<Seen> => {
      try {
        const parsed: unknown = JSON.parse(await fs.readFile(seenFile, "utf8"))
        return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Seen) : {}
      } catch {
        return {}
      }
    })
    const writeSeen = (seen: Seen) =>
      Effect.tryPromise({
        try: async () => {
          await fs.mkdir(path.dirname(seenFile), { recursive: true })
          const tmp = `${seenFile}.${process.pid}.tmp`
          await fs.writeFile(tmp, JSON.stringify(seen))
          await fs.rename(tmp, seenFile)
        },
        catch: (cause) => new Error(`Failed to record what was read: ${cause}`),
      })
    const ofHome = (seen: Seen, home: string) => (seen[path.resolve(home)] ??= { files: {}, removed: [] })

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
      // Titles are a nicety: a history that cannot be read costs none of the sessions, and only its newest part is read.
      const lines = await HarnessLive.tail(
        path.join(path.dirname(sessionsRoot), "history.jsonl"),
        MAX_HISTORY_BYTES,
      ).catch(() => [])
      for (const line of lines) {
        if (typeof line.session_id === "string" && typeof line.text === "string") titles.set(line.session_id, line.text)
      }
      return titles
    }

    const jsonlFiles = async (root: string, depth = Number.POSITIVE_INFINITY): Promise<string[]> => {
      const found: string[] = []
      const walk = async (dir: string, remaining: number) => {
        // A tool's folder that cannot be read at all is said; one project folder inside it costs only its own sessions.
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
          if (dir === root && error.code !== "ENOENT") throw error
          return []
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

    const externalID = (id: string) => id.slice(id.indexOf(":") + 1)

    /** Is there a file for every id by its name? Then there is nothing to find by reading all of them. */
    const carried = async (home: string, ids: readonly string[]) => {
      const dirs = await HarnessLive.folders(home)
      const names = (
        await Promise.all([
          ...dirs.claude.map((dir) => jsonlFiles(path.join(dir, "projects"), 1)),
          ...dirs.codex.map((dir) => jsonlFiles(path.join(dir, "sessions"))),
        ])
      )
        .flat()
        .map((file) => path.basename(file))
      return ids.every((id) => names.some((name) => name.includes(externalID(id))))
    }

    const collect = (
      home: string,
      now: number,
      ids?: readonly string[],
      only?: (file: string, stat: { mtimeMs: number; size: number }) => boolean,
    ) =>
      Effect.tryPromise({
        try: async (): Promise<Found[]> => {
          const out: Found[] = []
          const unread: string[] = []
          // Asked for by id, only the files carrying those ids are read. Either way every account folder counts.
          const named = ids?.map(externalID)
          const all = await HarnessLive.folders(home)
          for (const harness of ["claude", "codex"] as const) {
            const dirs = all[harness].map((dir) => path.join(dir, harness === "claude" ? "projects" : "sessions"))
            const files = (
              await Promise.all(dirs.map((dir) => jsonlFiles(dir, harness === "claude" ? 1 : Number.POSITIVE_INFINITY)))
            )
              .flat()
              .filter((file) => !named || named.some((id) => path.basename(file).includes(id)))
            const titles = new Map(
              harness === "codex"
                ? (await Promise.all(dirs.map(async (dir) => [...(await codexTitles(dir))]))).flat()
                : [],
            )
            for (const file of files) {
              try {
                const stat = await fs.stat(file)
                // A whole scan leaves very long ones out; one asked for by name is brought over, newest part first.
                const long = stat.size > HarnessLive.MAX_IMPORT_BYTES
                if (!stat.isFile() || stat.size === 0 || (long && ids === undefined)) continue
                if (only && !only(file, stat)) continue
                const text = await HarnessLive.transcriptText(file, stat.size)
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
                // Locked by its program, or not ours to read: the others still count.
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread.push(file)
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
          if (unread.length > 0) console.warn("harness sessions that could not be read:", unread.length)
          return [...canonical.values()].sort((a, b) => b.summary.updatedAt - a.summary.updatedAt)
        },
        catch: (cause) =>
          new Error(`Failed to scan harness sessions: ${cause instanceof Error ? cause.message : String(cause)}`),
      })

    const plans = HarnessLive.keeper((dir) => ClaudeUsage.read(dir))

    const live = Effect.fn("SessionHarness.live")(function* (input: ScanInput = {}) {
      const now = input.now ?? Date.now()
      const found = yield* Effect.tryPromise({
        try: () => HarnessLive.scan({ home: input.home ?? Global.Path.home, now, resetAt: plans.freshAt }),
        catch: (cause) =>
          new Error(`Failed to read live agents: ${cause instanceof Error ? cause.message : String(cause)}`),
      })
      // Every Claude sign-in on the computer has its own meter, whether or not it has an agent out right now.
      const windows = [...plans(found.folders.claude, now), ...found.plans]
      // A Claude asleep on a limit wakes when its own sign-in is fresh again.
      const agents = found.agents.map((agent) => {
        if (agent.reason !== "limit" || agent.until !== undefined || !agent.folder) return agent
        const until = plans.freshAt(agent.folder, now)
        return until === undefined ? agent : { ...agent, until }
      })
      return { agents, plans: windows }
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

    const transferred = (entry: Found, directory: string | undefined, now: number) => {
      const { summary, parsed } = entry
      const location = Location.Ref.make({
        directory: AbsolutePath.make(
          directory ??
            (parsed.project !== undefined && path.isAbsolute(parsed.project)
              ? parsed.project
              : path.dirname(summary.file)),
        ),
      })
      const data = HarnessConvert.toTransferData(parsed, location, {
        file: summary.file,
        live: Harness.isLive(summary.updatedAt, now),
        lastActiveAt: summary.updatedAt,
        importedAt: now,
      })
      return { location, data }
    }

    const importSessions = Effect.fn("SessionHarness.import")(function* (input: ImportInput = {}) {
      const home = input.home ?? Global.Path.home
      const now = input.now ?? Date.now()
      // A file that does not carry its id in its name is found by reading them all, as before.
      const ids = input.ids
      const narrow = ids !== undefined && (yield* Effect.promise(() => carried(home, ids)))
      const found = yield* collect(home, now, narrow ? ids : undefined)
      const wanted =
        input.ids === undefined ? found : input.ids.map((id) => found.find((entry) => entry.summary.id === id))
      const missing = input.ids === undefined ? [] : input.ids.filter((id, index) => wanted[index] === undefined)
      if (missing.length > 0) return yield* new UnknownSessionError({ ids: missing })
      const report: ImportReport = { imported: [], skipped: [], failed: [] }
      for (const entry of wanted) {
        if (!entry) continue
        const { summary } = entry
        const { location, data } = transferred(entry, undefined, now)
        const imported = yield* transfer.import({ data, location }).pipe(
          Effect.map((info) => ({ ok: true as const, info })),
          Effect.catchTags({
            "SessionTransfer.ImportConflictError": (conflict) =>
              Effect.succeed({
                ok: false as const,
                reason: "already-imported" as const,
                sessionID: conflict.sessionID,
              }),
          }),
          Effect.catch((error) => Effect.succeed({ ok: false as const, error: String(error) })),
        )
        if (imported.ok) report.imported.push({ sessionID: imported.info.id, source: summary })
        else if ("reason" in imported)
          report.skipped.push({ source: summary, reason: imported.reason, sessionID: imported.sessionID })
        else report.failed.push({ source: summary, error: imported.error })
      }
      // Into memory now, not at the next start. On its own: a long history does not hold up the answer.
      yield* Effect.forEach(report.imported, (entry) => memory.index(entry.sessionID), { discard: true }).pipe(
        Effect.ignoreCause,
        Effect.forkIn(scope),
      )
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

    const intake = Effect.fn("SessionHarness.intake")(function* (input: { home?: string; on?: boolean } = {}) {
      const home = input.home ?? Global.Path.home
      const seen = yield* readSeen
      const mine = ofHome(seen, home)
      if (input.on !== undefined) {
        // "From now on": what counts is written after the switch was turned.
        if (input.on && !mine.on) mine.since = Date.now()
        mine.on = input.on
        yield* writeSeen(seen)
      }
      const agreed = (yield* readMarker)[path.resolve(home)]?.outcome === "imported"
      return { agreed, on: mine.on === true, lookedAt: mine.lookedAt }
    })

    /**
     * A chat that is here already and has grown: its new turns are added. The last imported turn is written again, it
     * may have been read while it was being answered. One the person went on with here is theirs, and is left alone.
     */
    const grow = Effect.fnUntraced(function* (entry: Found, now: number) {
      const sessionID = transferred(entry, undefined, now).data.info.id
      const here = yield* sessions.get(sessionID)
      const { data } = transferred(entry, here.location.directory, now)
      const stored = yield* sessions.messages({ sessionID, order: "asc" })
      if (stored.some((message, index) => data.messages[index]?.id !== message.id)) return false
      const last = stored.at(-1)
      if (last)
        yield* bus.publish(
          SessionEvent.RevertEvent.Committed,
          { sessionID, to: last.id },
          { location: here.location },
        )
      // The name it has here stays: the person may have given it.
      yield* transfer.append({ data: { ...data, info: { ...data.info, title: here.title } } })
      return true
    })

    const look = Effect.fn("SessionHarness.look")(function* (input: ScanInput = {}) {
      const home = input.home ?? Global.Path.home
      const now = input.now ?? Date.now()
      const state = yield* intake({ home })
      const taken: Session.ID[] = []
      // Memory off is off: nothing is copied for it either.
      if (!state.agreed || !state.on || !(yield* memory.enabled)) return { taken }
      const before = ofHome(yield* readSeen, home)
      const changed = new Map<string, string>()
      const found = yield* collect(home, now, undefined, (file, stat) => {
        const stamp = `${stat.mtimeMs}:${stat.size}`
        // Never read by itself yet: only what was written since the switch, so that nothing the person left out or
        // deleted comes back.
        const wanted = before.files[file] === undefined ? stat.mtimeMs > before.since! : before.files[file] !== stamp
        if (wanted) changed.set(file, stamp)
        return wanted
      })
      for (const entry of found) {
        const { location, data } = transferred(entry, undefined, now)
        const sessionID = data.info.id
        if (before.removed.includes(sessionID)) continue
        const done = yield* transfer.import({ data, location }).pipe(
          Effect.as(true),
          Effect.catchTag("SessionTransfer.ImportConflictError", () => grow(entry, now)),
          Effect.catch((error) =>
            Effect.logWarning("Could not take in a chat", error).pipe(
              Effect.map(() => {
                changed.delete(entry.summary.file)
                return false
              }),
            ),
          ),
        )
        if (!done) continue
        taken.push(sessionID)
        yield* memory.index(sessionID).pipe(Effect.ignoreCause)
      }
      const seen = yield* readSeen
      const mine = ofHome(seen, home)
      Object.assign(mine.files, Object.fromEntries(changed))
      mine.lookedAt = now
      yield* writeSeen(seen)
      return { taken }
    }, one.withPermits(1))

    // A deleted chat takes its hand-overs along: they hold its words.
    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) =>
        Effect.gen(function* () {
          // A chat that was brought over and deleted here stays deleted, however it goes on over there.
          if (!event.data.sessionID.startsWith("ses_import_")) return
          const seen = yield* readSeen
          for (const home of new Set([path.resolve(Global.Path.home), ...Object.keys(seen)]))
            ofHome(seen, home).removed.push(event.data.sessionID)
          yield* writeSeen(seen)
        }).pipe(Effect.ignoreCause, Effect.andThen(Effect.tryPromise(() => GoOn.forget(handovers, event.data.sessionID)))).pipe(
          Effect.catch(() => Effect.logWarning("Could not delete the hand-over of a deleted session")),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    const programs = Effect.fn("SessionHarness.programs")(function* () {
      return Programs.find()
    })

    const handover = Effect.fn("SessionHarness.handover")(function* (sessionID: Session.ID) {
      const session = yield* sessions.get(sessionID)
      const messages = yield* sessions.messages({ sessionID, order: "asc" })
      const repository = yield* git.repo
        .discover(AbsolutePath.make(session.location.directory))
        .pipe(Effect.orElseSucceed(() => undefined))
      const branch = repository
        ? yield* git.history.branch(repository).pipe(Effect.orElseSucceed(() => undefined))
        : undefined
      const commit = repository
        ? yield* git.history.head(repository).pipe(Effect.orElseSucceed(() => undefined))
        : undefined
      const redactor = yield* envSecrets.redactor(session.projectID).pipe(Effect.orElseSucceed(() => undefined))
      const now = yield* Clock.currentTimeMillis
      const file = yield* Effect.tryPromise({
        try: () =>
          GoOn.write(handovers, {
            chat: { id: session.id, title: session.title, directory: session.location.directory },
            messages,
            branch,
            commit,
            now,
            redactor,
          }),
        catch: (cause) =>
          new Error(`Failed to write the hand-over: ${cause instanceof Error ? cause.message : String(cause)}`),
      })
      return { path: file }
    })

    return Service.of({ scan, live, import: importSessions, settleOffer, intake, look, programs, handover })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionTransfer.node, Session.node, Git.node, EnvSecret.node, Global.node, Bus.node, SessionMemory.node],
})
