export * as Automation from "./automation.js"

import { randomUUID } from "node:crypto"
import os from "node:os"
import path from "node:path"
import { isDeepStrictEqual } from "node:util"
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, min, ne, or, sql, type SQL } from "drizzle-orm"
import {
  absurd,
  Cause,
  Clock,
  Context,
  Cron,
  DateTime,
  Deferred,
  Effect,
  Fiber,
  FiberMap,
  Latch,
  Layer,
  Option,
  Result,
  Schedule,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { Money } from "@openrho/schema/money"
import { Node, makeGlobalNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { FSUtil } from "@openrho/util/fs-util"
import {
  Action,
  ActionInput,
  CreateInput,
  durationMillis,
  ID,
  Info,
  Outcome,
  Request,
  Run,
  Runs,
  runSessionID,
  Status,
  Target,
  Trigger,
  Usage,
} from "@openrho/schema/automation"
import type { ProjectID } from "@openrho/schema/project-id"
import { AbsolutePath } from "@openrho/schema/schema"
import { Agent } from "./agent.js"
import { type Invocation, matchesAuthor } from "./automation/author.js"
import { AutomationCode } from "./automation/code.js"
import { AutomationEvent } from "./automation/event.js"
import { AutomationShell } from "./automation/shell.js"
import { AutomationRunTable, AutomationTable } from "./automation/sql.js"
import { Config } from "./config.js"
import { Database } from "./database/database.js"
import { FileSystem } from "./filesystem.js"
import { Guard } from "./guard.js"
import { GuardMemory } from "./guard/memory.js"
import { SessionLetter } from "./session/letter.js"
import { Instance } from "./instance/service.js"
import { LeaderLease } from "./kv/lease.js"
import { Location } from "./location.js"
import { LocationServiceMap } from "./location-service-map.js"
import { Model } from "./model.js"
import { Permission } from "./permission.js"
import { Plugin } from "./plugin/service.js"
import { Project } from "./project.js"
import { Session } from "./session.js"
import { SessionExecution } from "./session/execution.js"
import { SessionRecent } from "./session/execution/recent.js"
import { SessionMessage } from "./session/message.js"
import { SessionSchema } from "./session/schema.js"
import { MemoryLevel } from "./rho/memory-level.js"
import { SessionInboxTable, SessionMessageTable, SessionTable } from "./session/sql.js"
import { SubagentDepth } from "./session/subagent-depth.js"
import { ShellResult } from "./shell/result.js"

export { Action, ActionInput, CreateInput, ID, Info, Outcome, Request, Status, Target, Trigger }

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Automation.NotFoundError", {
  automationID: ID,
}) {
  override get message() {
    return `Automation not found: ${this.automationID}`
  }
}

export class InvalidError extends Schema.TaggedError<InvalidError>()("Automation.InvalidError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

const AWAY = "Its chat works on another computer now, and so does this timer"

export class DisabledError extends Schema.TaggedError<DisabledError>()("Automation.DisabledError", {}) {
  override get message() {
    return "Automations are disabled. Set automations to true in config to enable them."
  }
}

export interface ListInput {
  readonly sessionID?: SessionSchema.ID
  readonly projectID?: ProjectID
  /** Only automations in the project that owns this absolute directory, or that ran in it. */
  readonly directory?: string
}

/** An automation as it travels with its chat: whole, but for the project it is in and the mark that holds it. */
type CarriedAutomation = Omit<typeof AutomationTable.$inferSelect, "project_id" | "away">
export interface Carried {
  readonly automations: readonly CarriedAutomation[]
  readonly runs: readonly (typeof AutomationRunTable.$inferSelect)[]
}

export interface Interface {
  readonly create: (
    input: CreateInput,
    invocation?: Invocation,
  ) => Effect.Effect<Info, InvalidError | DisabledError | Session.NotFoundError | Permission.Error>
  /** Oldest first, leaving out automations whose directory has automations off. */
  readonly list: (input?: ListInput) => Effect.Effect<Info[], InvalidError | DisabledError | Session.NotFoundError>
  /**
   * These fail with DisabledError when the automation's directory has automations off. `get` with a `projectID`
   * treats an automation in another project as missing, whatever its directory's config.
   */
  readonly get: (
    id: ID,
    options?: { readonly projectID?: ProjectID },
  ) => Effect.Effect<Info, NotFoundError | DisabledError>
  readonly pause: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError>
  /**
   * Stops it now: pauses it so nothing new starts, kills a shell command or script running here, and takes back a
   * prompt it admitted that nobody has read yet.
   */
  readonly stop: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError>
  readonly resume: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError>
  /** The newest runs of an automation, and what all of them spent together. */
  readonly runHistory: (
    id: ID,
    options?: { readonly limit?: number },
  ) => Effect.Effect<Runs, NotFoundError | DisabledError>
  /** Runs an active timer automation once now, leaving its schedule as it was. Event watches can't run now. */
  readonly runNow: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError | InvalidError>
  readonly remove: (id: ID) => Effect.Effect<void, NotFoundError | DisabledError | InvalidError>
  /**
   * Holds every automation these chats made, for the move that takes them elsewhere: none runs or can be resumed here
   * until `release` names the same move. Answers what travels, and which still work now. Asked again, the same.
   */
  readonly hold: (
    sessionIDs: readonly SessionSchema.ID[],
    move: string,
  ) => Effect.Effect<{ readonly carried: Carried; readonly busy: readonly ID[] }>
  /** The same, only looked at: what travels when a copy is made while they work on. */
  readonly carried: (sessionIDs: readonly SessionSchema.ID[]) => Effect.Effect<Carried>
  /**
   * Puts automations that arrived with their chat here, still held. One that is here already is replaced only when the
   * same move holds it; one the same move holds that did not arrive was deleted where it was, and goes here too.
   */
  readonly place: (
    carried: Carried,
    to: { readonly move: string; readonly projectID: ProjectID; readonly directory: (was: string) => string },
  ) => Effect.Effect<void, InvalidError>
  /** Lets go of what this move holds. An active one runs here from now on; a time that passed meanwhile runs once. */
  readonly release: (move: string) => Effect.Effect<void>
  /** Whether automations are enabled in the config of `directory`. */
  readonly enabled: (directory: string) => Effect.Effect<boolean, FileSystem.DirectoryNotFoundError>
  /** Runs every automation that is due now, at most once each. */
  readonly tick: Effect.Effect<void>
  /** Whether any automation is active, waiting on a timer or an event, so the process that runs them must stay up. */
  readonly waiting: Effect.Effect<boolean>
  /**
   * The runs in progress in this process, and how many have started since it began (it only grows). A run can outlive
   * its schedule (a last shell run still going once its row is done), and one can start and end between two looks.
   */
  readonly runs: Effect.Effect<{ readonly running: number; readonly started: number }>
  /**
   * Owns timer ticks and MCP subscriptions until interrupted. A SQLite lease elects one scheduler per database.
   */
  readonly run: Effect.Effect<never>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Automation") {}

type Row = typeof AutomationTable.$inferSelect
type RunRow = typeof AutomationRunTable.$inferSelect

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const MIN_PROMPT_INTERVAL = MINUTE
const MIN_CODE_INTERVAL = 15_000
/** A run this far past its due time is marked late. */
const LATE_AFTER = MINUTE
/** The loop re-reads the table at least this often, so clock jumps and missed doorbells are caught. */
const MAX_SLEEP = 30_000
const LEADER_KEY = "automation:leader"
const LEADER_TTL = 2 * MAX_SLEEP
/** What the tools of a script said about themselves when a person allowed it, sealed with what else people allowed. */
const SAID = "guard:said:"
/** How long a due automation waits before reading config again while automations are disabled there. */
const DISABLED_RETRY = HOUR
/** How long an automation whose prompt failed waits before trying again. */
const HELD = "It waits for your yes in the chat that made it"
const REFUSED = "You said no, so it did not run"
const STOPPED = "You stopped it"
const ENDED = "OpenRho closed while it waited for your yes. It asks again the next time it runs"
const FAILED_RETRY = 5 * MINUTE
const TICK_CONCURRENCY = 4
/** How many runs a read of an automation's history fills in before it answers, so a long list cannot stall the page. */
const UNREAD_RUNS = 200

const duration = (value: string) =>
  Option.match(durationMillis(value), {
    onNone: () => Effect.fail(new InvalidError({ reason: `Invalid duration: ${value}` })),
    onSome: (millis) =>
      millis > 0
        ? Effect.succeed(millis)
        : Effect.fail(new InvalidError({ reason: `Duration must be positive: ${value}` })),
  })

/** Stored durations were validated on create. */
const millis = (value: string) =>
  Option.getOrThrowWith(durationMillis(value), () => new Error(`Invalid duration: ${value}`))

const RELATIVE = /^in\s+(.+)$/i
const OFFSET = /\d(?:z|[+-]\d{2}:?\d{2})$/i

/** Parses "in 10 minutes", an instant with an offset, or a wall-clock time in `zone`. */
const parseTime = (raw: string, zone: DateTime.TimeZone, now: number) => {
  const input = raw.trim()
  const relative = RELATIVE.exec(input)
  if (relative) {
    return Option.flatMap(durationMillis(relative[1]), (delay) =>
      delay > 0 ? Option.some(now + delay) : Option.none(),
    )
  }
  return Option.map(
    OFFSET.test(input) ? DateTime.make(input) : DateTime.makeZoned(input, { timeZone: zone, adjustForTimeZone: true }),
    DateTime.toEpochMillis,
  )
}

const cronNext = Option.liftThrowable(Cron.next)

/**
 * The first slot strictly after `now`, or undefined if the expression never matches a date. When clocks fall back,
 * Cron.next maps a repeated wall-clock time to its first occurrence, which is already past during the repeated hour,
 * so no slot runs twice: step past each such slot until one lands after `now`.
 */
const nextCron = (cron: Cron.Cron, now: number, from = now): number | undefined => {
  const next = cronNext(cron, new Date(from))
  if (Option.isNone(next)) return undefined
  const at = next.value.getTime()
  return at > now ? at : nextCron(cron, now, at + HOUR)
}

/** The first slot strictly after `now`, or undefined for `at` and `event`. Missed slots are skipped, so downtime runs once. */
const following = (row: Pick<Row, "trigger" | "tz" | "next_due_at">, now: number) => {
  const trigger = row.trigger
  switch (trigger.type) {
    case "at":
    case "event":
      return undefined
    case "every": {
      // Keep the phase: skip every missed slot rather than running them in a burst.
      const every = millis(trigger.every)
      const due = row.next_due_at ?? now
      return due + (Math.floor((now - due) / every) + 1) * every
    }
    case "cron":
      return nextCron(Cron.parseUnsafe(trigger.cron, row.tz), now)
    default:
      return absurd<number | undefined>(trigger)
  }
}

const finished = (row: Pick<Row, "expires_at">, next: number | undefined) =>
  next === undefined || (row.expires_at !== null && next > row.expires_at)

const expired = (row: Pick<Row, "expires_at">, now: number) => row.expires_at !== null && now > row.expires_at

const optionalTime = (value: number | null) => (value === null ? undefined : DateTime.makeUnsafe(value))

const deliverySummary = (sessionID: SessionSchema.ID, subagent?: Agent.ID) =>
  `${subagent === undefined ? "Prompted" : "Started subagent"} ${sessionID}`

const toInfo = (row: Row, running: boolean): Info => ({
  id: row.id,
  name: row.name,
  projectID: row.project_id,
  sessionID: row.session_id ?? undefined,
  directory: row.directory,
  trigger: row.trigger,
  tz: row.tz,
  action: row.action,
  expires: optionalTime(row.expires_at),
  status: row.status,
  nextDueAt: optionalTime(row.next_due_at),
  runCount: row.run_count,
  lastRunAt: optionalTime(row.last_run_at),
  lastDueAt: optionalTime(row.last_due_at),
  lastOutcome: row.last_outcome ?? undefined,
  lastOutput: row.last_output ?? undefined,
  ...(running && { running }),
  state: row.state ?? undefined,
  time: { created: DateTime.makeUnsafe(row.time_created), updated: DateTime.makeUnsafe(row.time_updated) },
})

const toRun = (row: RunRow): Run => ({
  run: row.run,
  at: DateTime.makeUnsafe(row.at),
  outcome: row.outcome,
  ...(row.session_id !== null && { sessionID: row.session_id }),
  ...(row.usage_known && {
    usage: {
      tokens: {
        input: row.tokens_input,
        output: row.tokens_output,
        reasoning: row.tokens_reasoning,
        cache: { read: row.tokens_cache_read, write: row.tokens_cache_write },
      },
      cost: Money.USD.make(row.cost),
    },
  }),
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* Database.Service
    const db = database.db
    const fs = yield* FSUtil.Service
    const sessions = yield* Session.Service
    const projects = yield* Project.Service
    const locations = yield* LocationServiceMap.Service
    const instances = yield* Instance.Service
    const memory = yield* GuardMemory.Service
    const guard = yield* Guard.Service
    const execution = yield* SessionExecution.Service
    const scope = yield* Effect.scope
    const doorbell = yield* Latch.make()
    const watches = yield* FiberMap.make<ID>()
    // Runs in progress in this process, counted because a timer slot can start before the previous command exits.
    /** Runs that wait for a person's yes. */
    const held = new Set<ID>()
    const inflight = new Map<ID, number>()
    // The fibers of the shell commands and scripts running now, so a stop can kill them where they run.
    const fibers = new Map<ID, Set<Fiber.Fiber<unknown, unknown>>>()
    let started = 0
    const running = <A, E, R>(id: ID, effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          started++
          inflight.set(id, (inflight.get(id) ?? 0) + 1)
        }),
        () => effect,
        () =>
          Effect.sync(() => {
            const left = (inflight.get(id) ?? 1) - 1
            if (left > 0) inflight.set(id, left)
            else inflight.delete(id)
          }),
      )
    const info = (row: Row) => toInfo(row, inflight.has(row.id))

    /**
     * The agent a run's child Session starts with, if `owner` could start it with the subagent tool: not hidden, not
     * primary-only, within the depth limit and already allowed in the owner's current Location. The code/tools
     * authorized when the automation was created do not grant permission to start a child. A `model` the target
     * names is resolved here too, in the same Location as the agent.
     */
    const subagent = (owner: SessionSchema.Info, id: Agent.ID, invocation?: Invocation, model?: string) =>
      Effect.gen(function* () {
        yield* Plugin.awaitActivation
        const location = yield* Location.Service
        if (location.project.id !== owner.projectID)
          return yield* new InvalidError({ reason: "The creating session's location is no longer in its project" })
        const config = yield* Config.Service
        const limit = yield* SubagentDepth.reached(owner, sessions, config)
        if (limit !== undefined) return yield* new InvalidError({ reason: `Subagent depth limit reached (${limit})` })
        const agents = yield* Agent.Service
        const agent = yield* agents.resolve(id)
        if (!agent) return yield* new InvalidError({ reason: `Unknown subagent: ${id}` })
        if (agent.hidden) return yield* new InvalidError({ reason: `Subagent ${id} is hidden` })
        if (agent.mode === "primary") return yield* new InvalidError({ reason: `Agent ${id} is primary-only` })
        const creator = yield* agents.resolve(owner.agent)
        if (!creator)
          return yield* new InvalidError({
            reason: `Creating session's agent not found: ${owner.agent ?? "(default)"}`,
          })
        if (invocation && !matchesAuthor(owner, creator, invocation))
          return yield* new InvalidError({ reason: "Create the automation with the session's current agent" })
        const models = yield* Model.Service
        const resolved =
          model === undefined
            ? undefined
            : yield* Model.resolveRef(models, model).pipe(
                Effect.mapError((error) => new InvalidError({ reason: error.reason })),
              )
        const permission = yield* Permission.Service
        yield* permission
          .assert({
            action: "subagent",
            resources: [agent.id],
            ...(invocation ?? { sessionID: owner.id, agent: creator.id }),
          })
          .pipe(
            // Only consulted for an ask. Never borrow an ambient grant, even if a hook turned a config allow into an ask.
            Effect.provideService(Permission.Unattended, [{ action: "subagent", resource: "*", effect: "deny" }]),
            Effect.catchTag(
              "Permission.BlockedError",
              (error) => new InvalidError({ reason: `Cannot start subagent ${id}: ${error.message}` }),
            ),
          )
        return { agent, model: resolved }
      }).pipe(instances.provide(owner))

    /** Runs `effect` in the Location of `directory`; fails with DirectoryNotFoundError when the folder is gone. */
    const inDirectory =
      (directory: string) =>
      <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.provide(effect, locations.get(LocationServiceMap.canonical({ directory: AbsolutePath.make(directory) })))

    // Config is per location, so an automation follows the config of the directory it runs in.
    const settings = (directory: string) =>
      Effect.gen(function* () {
        const config = yield* Config.Service
        const entries = yield* config.entries()
        return {
          enabled: Config.latest(entries, "automations") ?? true,
          timezone: Config.latest(entries, "timezone"),
        }
      }).pipe(inDirectory(directory))

    // An automation whose folder is gone stays manageable, so it can be inspected and deleted.
    const visible = (directory: string) =>
      settings(directory).pipe(
        Effect.map((value) => value.enabled),
        Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(true)),
      )

    /**
     * The row of an automation callers may manage: it exists, is in `projectID` when given, and its directory has
     * automations on. Ownership is checked first so another project's config is never read.
     */
    const findVisible = (id: ID, projectID?: ProjectID) =>
      Effect.gen(function* () {
        const row = yield* find(id)
        if (projectID !== undefined && row.project_id !== projectID)
          return yield* new NotFoundError({ automationID: id })
        if (!(yield* visible(row.directory))) return yield* new DisabledError()
        return row
      })

    const find = (id: ID) =>
      db
        .select()
        .from(AutomationTable)
        .where(eq(AutomationTable.id, id))
        .get()
        .pipe(
          Effect.orDie,
          Effect.flatMap((row) => (row ? Effect.succeed(row) : Effect.fail(new NotFoundError({ automationID: id })))),
        )

    /**
     * Writes what came of running `row`, but only while its run_count is the one that was read: if another process
     * has recorded a run since, as after a leader handoff mid-run, this write would clobber its state or count the
     * run twice. A pause that landed meanwhile wins too, except with `evenIfPaused`, for a run that already happened:
     * that is still counted, and the automation stays paused unless the run was its last. True when the write landed,
     * so a run nobody counted is never recorded.
     */
    const settle = (row: Row, values: Partial<Row>, options?: { readonly evenIfPaused: boolean }) =>
      db
        .update(AutomationTable)
        .set(values)
        .where(
          and(
            eq(AutomationTable.id, row.id),
            eq(AutomationTable.run_count, row.run_count),
            options?.evenIfPaused ? ne(AutomationTable.status, "done") : eq(AutomationTable.status, "active"),
          ),
        )
        .returning({ id: AutomationTable.id })
        .get()
        .pipe(
          Effect.orDie,
          Effect.map((row) => row !== undefined),
        )

    const pauseWith = (row: Row, now: number, reason: string) =>
      settle(
        row,
        { status: "paused", last_outcome: "failed", last_output: reason, retry_at: null, time_updated: now },
        { evenIfPaused: true },
      )

    /** One row per admitted run. A run that prompted a Session starts unknown, and is filled once its answer is read. */
    const recordRun = Effect.fnUntraced(function* (
      row: Row,
      run: number,
      input: {
        readonly at: number
        readonly outcome: Outcome
        readonly sessionID?: SessionSchema.ID
        readonly messageID?: SessionMessage.ID
      },
    ) {
      yield* db
        .insert(AutomationRunTable)
        .values({
          automation_id: row.id,
          run,
          at: input.at,
          outcome: input.outcome,
          session_id: input.sessionID ?? null,
          message_id: input.messageID ?? null,
          // A shell command or a script that sends nothing spends no model tokens: known, at nothing.
          usage_known: input.messageID === undefined,
          time_updated: input.at,
        })
        .onConflictDoNothing()
        .run()
        .pipe(Effect.orDie)
    })

    /** Keeps a run's fiber so `stop` can interrupt it; a fiber that already ended is forgotten. */
    const track = (id: ID, fiber: Fiber.Fiber<unknown, unknown>) =>
      Effect.sync(() => {
        const set = fibers.get(id) ?? new Set()
        for (const item of set) if (item.pollUnsafe() !== undefined) set.delete(item)
        set.add(fiber)
        fibers.set(id, set)
      })

    /** A run a person stopped before it could record itself: it counts now, and says why it ended. */
    const stoppedRun = Effect.fnUntraced(function* (row: Row, run: number) {
      const now = yield* Clock.currentTimeMillis
      yield* db
        .update(AutomationTable)
        .set({ run_count: run, last_run_at: now, last_outcome: "stopped", last_output: STOPPED, time_updated: now })
        .where(
          and(
            eq(AutomationTable.id, row.id),
            eq(AutomationTable.run_count, row.run_count),
            ne(AutomationTable.status, "done"),
          ),
        )
        .run()
        .pipe(Effect.orDie)
      yield* recordRun(row, run, { at: now, outcome: "stopped" })
    })

    /**
     * Takes back every prompt a run admitted if nobody has read it yet, so a stop stops what comes next too. Returns the
     * runs whose prompts were taken back; a prompt a chat already read is the chat's work now.
     */
    const cancelAdmitted = (row: Row) =>
      Effect.gen(function* () {
        const admitted = yield* db
          .select({ id: SessionInboxTable.id, sessionID: SessionInboxTable.session_id, run: AutomationRunTable.run })
          .from(SessionInboxTable)
          .innerJoin(AutomationRunTable, eq(AutomationRunTable.message_id, SessionInboxTable.id))
          .where(eq(AutomationRunTable.automation_id, row.id))
          .all()
          .pipe(Effect.orDie)
        const prompts = new Map(admitted.map((item) => [item.id, item] as const))
        // A run counted but not kept yet has no row of its own: its prompt is still the row's last one.
        if (row.last_message_id !== null && !prompts.has(row.last_message_id)) {
          const last = yield* db
            .select({ sessionID: SessionInboxTable.session_id })
            .from(SessionInboxTable)
            .where(eq(SessionInboxTable.id, row.last_message_id))
            .get()
            .pipe(Effect.orDie)
          if (last)
            prompts.set(row.last_message_id, { id: row.last_message_id, sessionID: last.sessionID, run: row.run_count })
        }
        const taken = yield* Effect.forEach([...prompts.values()], (prompt) =>
          sessions.cancelInbox({ sessionID: prompt.sessionID, inboxID: prompt.id }).pipe(
            Effect.as(prompt.run),
            Effect.catchTag("Session.InboxConflictError", () => Effect.succeed(undefined)),
            Effect.catchTag("Session.NotFoundError", () => Effect.succeed(undefined)),
          ),
        )
        return taken.filter((run): run is number => run !== undefined)
      })

    const settleRun = (
      row: Row,
      run: number,
      outcome: Outcome,
      now: number,
      options?: { readonly spentNothing: boolean },
    ) =>
      db
        .update(AutomationRunTable)
        .set({ outcome, ...(options?.spentNothing && { usage_known: true }), time_updated: now })
        .where(and(eq(AutomationRunTable.automation_id, row.id), eq(AutomationRunTable.run, run)))
        .run()
        .pipe(Effect.orDie)

    /**
     * What the model spent answering the prompt with `messageID`: the assistant and compaction steps after it, up to
     * the next prompt in that Session. Undefined until that turn ended (its idle marker, or the next prompt), so a run
     * in progress is never counted as one that spent nothing.
     */
    const spentBy = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, messageID: SessionMessage.ID) {
      const prompt = yield* db
        .select({ seq: SessionMessageTable.seq })
        .from(SessionMessageTable)
        .where(eq(SessionMessageTable.id, messageID))
        .get()
        .pipe(Effect.orDie)
      // Taken back before delivery, or its Session deleted: what it spent is not known.
      if (!prompt) return undefined
      const next = yield* db
        .select({ seq: min(SessionMessageTable.seq) })
        .from(SessionMessageTable)
        .where(
          and(
            eq(SessionMessageTable.session_id, sessionID),
            gt(SessionMessageTable.seq, prompt.seq),
            eq(SessionMessageTable.type, "user"),
          ),
        )
        .get()
        .pipe(Effect.orDie)
      const summed = yield* db
        .select({
          steps: sql<number>`count(*) filter (where ${SessionMessageTable.type} in ('assistant', 'compaction'))`,
          counted: sql<number>`count(*) filter (where json_extract(${SessionMessageTable.data}, '$.tokens') is not null)`,
          idle: sql<number>`count(*) filter (where ${SessionMessageTable.type} = 'idle')`,
          input: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.tokens.input')), 0)`,
          output: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.tokens.output')), 0)`,
          reasoning: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.tokens.reasoning')), 0)`,
          cacheRead: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.tokens.cache.read')), 0)`,
          cacheWrite: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.tokens.cache.write')), 0)`,
          cost: sql<number>`coalesce(sum(json_extract(${SessionMessageTable.data}, '$.cost')), 0)`,
        })
        .from(SessionMessageTable)
        .where(
          and(
            eq(SessionMessageTable.session_id, sessionID),
            gt(SessionMessageTable.seq, prompt.seq),
            next?.seq == null ? undefined : lt(SessionMessageTable.seq, next.seq),
          ),
        )
        .get()
        .pipe(Effect.orDie)
      if (!summed) return undefined
      // A later prompt already ended this turn; without one, its idle marker says the answer is whole.
      if (summed.idle === 0 && next?.seq == null) return undefined
      // The turn ended before any model step: nothing was spent, and that is known.
      if (summed.steps === 0)
        return {
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          cost: Money.USD.make(0),
        } satisfies Usage
      // Steps that reported no usage at all leave the spend unknown.
      if (summed.counted === 0) return undefined
      return {
        tokens: {
          input: summed.input,
          output: summed.output,
          reasoning: summed.reasoning,
          cache: { read: summed.cacheRead, write: summed.cacheWrite },
        },
        cost: Money.USD.make(summed.cost),
      } satisfies Usage
    })

    /** Keeps what a run spent, once: the second reader of a run finds its answer already counted. */
    const fillRun = Effect.fnUntraced(function* (row: Row, run: RunRow) {
      if (run.usage_known || run.session_id === null || run.message_id === null) return
      const spent = yield* spentBy(run.session_id, run.message_id)
      if (!spent) return
      const now = yield* Clock.currentTimeMillis
      yield* db
        .update(AutomationRunTable)
        .set({
          usage_known: true,
          tokens_input: spent.tokens.input,
          tokens_output: spent.tokens.output,
          tokens_reasoning: spent.tokens.reasoning,
          tokens_cache_read: spent.tokens.cache.read,
          tokens_cache_write: spent.tokens.cache.write,
          cost: spent.cost,
          time_updated: now,
        })
        .where(
          and(
            eq(AutomationRunTable.automation_id, row.id),
            eq(AutomationRunTable.run, run.run),
            eq(AutomationRunTable.usage_known, false),
          ),
        )
        .run()
        .pipe(Effect.orDie)
    })

    const pending = (id: SessionMessage.ID) =>
      db
        .select({ id: SessionInboxTable.id })
        .from(SessionInboxTable)
        .where(eq(SessionInboxTable.id, id))
        .get()
        .pipe(
          Effect.orDie,
          Effect.map((row) => row !== undefined),
        )

    const existing = (sessionID: SessionSchema.ID) =>
      sessions.get(sessionID).pipe(Effect.catchTag("Session.NotFoundError", () => Effect.undefined))

    /**
     * Advance a successful run's cursor or timer. A slow timer skips slots it missed while running. A manual run
     * leaves the schedule alone.
     */
    const advance = (row: Row, ended: number, done = false, event?: AutomationEvent.Message, manual = false) => {
      if (manual) return done ? { status: "done" as const, next_due_at: null } : {}
      if (event && row.event_position)
        return {
          ...(done ? { status: "done" as const } : {}),
          event_position: { ...row.event_position, cursor: event.position.cursor },
        }
      const next = following(row, ended)
      return done || finished(row, next) ? { status: "done" as const, next_due_at: null } : { next_due_at: next }
    }

    /** A helper works as freely as its own chat, so another chat's words go to that chat and not past it. */
    const otherHelper = Effect.fnUntraced(function* (from: SessionSchema.ID, to: SessionSchema.Info) {
      if (to.parentID === undefined || (yield* guard.root(from)) === (yield* guard.root(to.id))) return
      return yield* new InvalidError({ reason: SessionLetter.helper(to.id, to.parentID) })
    })

    /** Into another chat it is that chat's word, and works no more freely than the one that set the timer. */
    const letterFor = Effect.fnUntraced(function* (row: Row, to: Target) {
      if (row.session_id === null || to.session === undefined || to.session === row.session_id) return undefined
      const author = yield* existing(row.session_id)
      if (!author)
        return yield* new InvalidError({ reason: "The session that created this automation no longer exists" })
      const from = yield* guard.root(author.id)
      if (from === (yield* guard.root(to.session))) return undefined
      return yield* SessionLetter.timer(
        sessions,
        { sessionID: from, state: yield* guard.state(from) },
        to.session,
      ).pipe(Effect.catchTag("SessionLetter.RefusedError", (error) => new InvalidError({ reason: error.message })))
    })

    const promptTarget = Effect.fnUntraced(function* (row: Row, to: Target) {
      if (to.session !== undefined) {
        const target = yield* existing(to.session)
        if (!target) return yield* new InvalidError({ reason: `Target session ${to.session} no longer exists` })
        if (target.projectID !== row.project_id)
          return yield* new InvalidError({ reason: `Target session ${to.session} moved to another project` })
        if (row.session_id !== null) yield* otherHelper(row.session_id, target)
        return target.id
      }

      // The child hangs off the creating Session, so a run needs that Session.
      const owner = row.session_id === null ? undefined : yield* existing(row.session_id)
      if (!owner)
        return yield* new InvalidError({ reason: "The session that created this automation no longer exists" })
      if (owner.projectID !== row.project_id)
        return yield* new InvalidError({ reason: "The session that created this automation moved to another project" })
      const target = yield* subagent(owner, to.subagent, undefined, to.model)
      // The id is derived from the run too, so a retry adopts the child it already started instead of leaking one.
      // Like the subagent tool's children it inherits the parent's location and permissions, but it reports to no one.
      const child = yield* sessions.create({
        id: runSessionID(row.id, row.run_count + 1),
        parentID: owner.id,
        agent: target.agent.id,
        model: target.model ?? target.agent.model ?? owner.model,
        title: row.name,
      })
      // Session.create adopts an existing ID, even if its caller requested a different parent, agent or model.
      if (
        child.parentID !== owner.id ||
        child.agent !== target.agent.id ||
        child.projectID !== row.project_id ||
        (target.model !== undefined &&
          (child.model?.providerID !== target.model.providerID ||
            child.model?.id !== target.model.id ||
            (child.model?.variant ?? "default") !== (target.model.variant ?? "default")))
      )
        return yield* new InvalidError({
          reason: `Run child ${child.id} has a different parent, agent, model or project`,
        })
      if (!isDeepStrictEqual(child.location, owner.location))
        return yield* new InvalidError({ reason: `Run child ${child.id} is no longer in the creator's location` })
      if (!isDeepStrictEqual(child.permissions, owner.permissions))
        return yield* new InvalidError({ reason: `Run child ${child.id} no longer matches the creator's permissions` })
      return child.id
    })

    const codeFailed = Effect.fnUntraced(function* (
      row: Row,
      run: number,
      dueAt: number,
      now: number,
      outcome: Extract<AutomationCode.Outcome, { ok: false }>,
      event?: AutomationEvent.Message,
      manual = false,
    ) {
      const ended = yield* Clock.currentTimeMillis
      // Preserve the diagnostic even when logs alone would fill the budget.
      const reason = outcome.output === undefined ? outcome.error : `${outcome.error}\n${outcome.output}`
      // A failed run happened: it keeps its number and its place in the history, like one that ran and said nothing.
      const changed = yield* settle(
        row,
        {
          run_count: run,
          last_run_at: now,
          last_due_at: dueAt,
          failures: row.failures + 1,
          last_outcome: "failed",
          last_output: AutomationCode.boundedOutput(reason),
          retry_at: null,
          ...advance(row, ended, false, event, manual),
          time_updated: ended,
        },
        { evenIfPaused: true },
      )
      if (changed) yield* recordRun(row, run, { at: now, outcome: "failed" })
    })

    /**
     * Runs that waited for a yes when the engine stopped. Nobody said no, so what was to run once is due again, and
     * what runs often asks at its next time.
     */
    const askAgain = Effect.fnUntraced(function* (which: SQL) {
      const now = yield* Clock.currentTimeMillis
      const waited = and(which, eq(AutomationTable.last_output, HELD))
      yield* db
        .update(AutomationTable)
        .set({ last_output: ENDED, status: "active", next_due_at: now, time_updated: now })
        .where(and(waited, eq(AutomationTable.status, "done")))
        .run()
        .pipe(Effect.orDie)
      yield* db
        .update(AutomationTable)
        .set({ last_output: ENDED, time_updated: now })
        .where(waited)
        .run()
        .pipe(Effect.orDie)
    })

    const runShell = Effect.fnUntraced(function* (
      row: Row,
      action: Extract<Action, { type: "shell" }>,
      now: number,
      event?: AutomationEvent.Message,
      manual = false,
    ) {
      const run = row.run_count + 1
      const dueAt = manual ? now : (row.next_due_at ?? now)
      const late = now - dueAt >= LATE_AFTER
      // One question at a time: an earlier run still waits for a person's yes.
      if (held.has(row.id))
        return yield* settle(row, {
          last_outcome: "skipped",
          last_output: HELD,
          retry_at: null,
          ...advance(row, now, false, event, manual),
          time_updated: now,
        })
      const owner = row.session_id === null ? undefined : yield* existing(row.session_id)
      if (!owner) return yield* pauseWith(row, now, "The session that authorized this command no longer exists")
      // A workspace session's commands belong in its sandbox, which an automation here cannot reach.
      if (owner.location.workspaceID !== undefined)
        return yield* pauseWith(row, now, "The session that authorized this command runs in a workspace environment")
      const missingDirectory = () => pauseWith(row, now, `Directory no longer exists: ${row.directory}`)
      // The saved Location may still be cached after its directory is removed.
      if (!(yield* fs.isDir(row.directory))) return yield* missingDirectory()

      const admitted = yield* Deferred.make<void, FileSystem.DirectoryNotFoundError>()
      const admit = (values: Partial<Pick<Row, "last_outcome" | "last_output">> = {}) =>
        settle(
          row,
          {
            run_count: run,
            last_run_at: now,
            last_due_at: dueAt,
            retry_at: null,
            ...values,
            ...advance(row, now, false, event, manual),
            time_updated: now,
          },
          { evenIfPaused: true },
        ).pipe(
          Effect.flatMap((changed) =>
            changed ? recordRun(row, run, { at: now, outcome: values.last_outcome ?? "fired" }) : Effect.void,
          ),
          Effect.andThen(Deferred.succeed(admitted, undefined)),
        )
      const fiber = yield* Effect.gen(function* () {
        const guard = yield* AutomationShell.guarded(owner, row.name, action, row.directory).pipe(
          instances.provide(owner),
          Effect.catchTag("Session.NotFoundError", () =>
            Effect.succeed({ free: false, ask: Effect.succeed<AutomationShell.Answer>("no") }),
          ),
        )
        if (!guard.free) {
          // The schedule goes on while the question waits, however long that is.
          yield* admit({ last_outcome: "skipped", last_output: HELD })
          const said = yield* Effect.acquireUseRelease(
            Effect.sync(() => held.add(row.id)),
            () => guard.ask,
            () => Effect.sync(() => held.delete(row.id)),
          )
          const left = yield* db
            .select({ status: AutomationTable.status })
            .from(AutomationTable)
            .where(eq(AutomationTable.id, row.id))
            .get()
            .pipe(Effect.orDie)
          // Taken away or paused since: the yes came too late.
          if (!left || left.status === "paused") return
          if (said === "ended") return yield* askAgain(eq(AutomationTable.id, row.id))
          if (said === "no") {
            yield* db
              .update(AutomationTable)
              .set({ last_outcome: "skipped", last_output: REFUSED, time_updated: yield* Clock.currentTimeMillis })
              .where(eq(AutomationTable.id, row.id))
              .run()
              .pipe(Effect.orDie)
            return
          }
        }
        const started = yield* AutomationShell.start(owner, action, row.directory).pipe(Effect.result)

        // Advance on launch, so the next timer slot or event can start before this command exits.
        if (guard.free) yield* admit()

        const captured = Result.isSuccess(started) ? ShellResult.output(yield* started.success) : undefined
        const output = captured
          ? `Exit code: ${captured.exit ?? "unknown"}\n${captured.output}`
          : Result.isFailure(started)
            ? started.failure.message
            : ""
        // A late completion must not replace a newer run's result or the reason the automation paused.
        const outcome: Outcome = captured?.exit === 0 ? (late ? "late" : "fired") : "failed"
        const ended = yield* Clock.currentTimeMillis
        yield* db
          .update(AutomationTable)
          .set({
            last_outcome: outcome,
            last_output: AutomationCode.boundedOutput(output),
            time_updated: ended,
          })
          .where(
            and(
              eq(AutomationTable.id, row.id),
              eq(AutomationTable.run_count, run),
              ne(AutomationTable.status, "paused"),
            ),
          )
          .run()
          .pipe(Effect.orDie)
        yield* settleRun(row, run, outcome, ended)
      }).pipe(
        Effect.asVoid,
        (effect) => running(row.id, effect),
        inDirectory(row.directory),
        // A stop kills the command here, after it was admitted, so the run says who ended it. A one-shot's row is
        // already done, so the mark alone says the stop was for this run; an active row's mark is an older run's.
        Effect.onInterrupt(() =>
          Effect.gen(function* () {
            const current = yield* find(row.id).pipe(
              Effect.catchTag("Automation.NotFoundError", () => Effect.succeed(undefined)),
            )
            if (current?.last_outcome !== "stopped" || current.status === "active") return
            yield* settleRun(row, run, "stopped", yield* Clock.currentTimeMillis)
          }).pipe(Effect.catchCause(() => Effect.void)),
        ),
        Effect.onExit((exit) => Deferred.done(admitted, exit)),
        Effect.forkIn(scope),
      )
      yield* track(row.id, fiber)
      return yield* Deferred.await(admitted).pipe(
        Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory),
        // Stopped by a person: the command is killed with the fiber, and the run says why it ended.
        Effect.catchCauseIf(
          (cause) => Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.gen(function* () {
              const current = yield* find(row.id).pipe(
                Effect.catchTag("Automation.NotFoundError", () => Effect.succeed(undefined)),
              )
              if (current?.last_outcome !== "stopped" || current.status === "active")
                return yield* Effect.failCause(cause)
              return yield* settleRun(row, run, "stopped", yield* Clock.currentTimeMillis)
            }),
        ),
      )
    })

    const runAction = Effect.fnUntraced(
      function* (row: Row, now: number, event?: AutomationEvent.Message, manual = false) {
        const action = row.action
        if (action.type === "shell") return yield* runShell(row, action, now, event, manual)
        const run = row.run_count + 1
        const dueAt = manual ? now : (row.next_due_at ?? now)
        const late = now - dueAt >= LATE_AFTER
        const id = `msg_${row.id}_${run}`
        // Commit the action result and advance the cursor or timer together, only after any handoff is durable.
        const complete = Effect.fnUntraced(function* (
          values: Pick<Row, "last_output"> & Partial<Pick<Row, "state" | "failures" | "last_message_id">>,
          done = false,
          delivered?: { readonly sessionID: SessionSchema.ID; readonly messageID: SessionMessage.ID },
        ) {
          const ended = yield* Clock.currentTimeMillis
          const outcome: Outcome = late ? "late" : "fired"
          const changed = yield* settle(
            row,
            {
              ...values,
              run_count: run,
              last_run_at: now,
              last_due_at: dueAt,
              last_outcome: outcome,
              retry_at: null,
              ...advance(row, ended, done, event, manual),
              time_updated: action.type === "code" ? ended : now,
            },
            { evenIfPaused: true },
          )
          if (!changed) return
          yield* recordRun(row, run, { at: now, outcome, ...delivered })
        })

        const admit = (
          sessionID: SessionSchema.ID,
          text: string,
          values: Parameters<typeof complete>[0],
          done = false,
          letter?: Readonly<Record<string, unknown>>,
        ) => {
          // A code action's unsuffixed ID identifies its tool calls, not its returned prompt.
          const messageID = SessionMessage.ID.make(action.type === "code" ? `${id}_send` : id)
          return sessions.prompt(
            {
              sessionID,
              id: messageID,
              text,
              delivery: "steer",
              metadata: { automation: { id: row.id, name: row.name, run, dueAt, late }, ...letter },
            },
            complete({ ...values, last_message_id: messageID }, done, { sessionID, messageID }),
          )
        }

        switch (action.type) {
          case "prompt": {
            const text = event ? AutomationEvent.prompt(action.prompt, event) : action.prompt
            // One oversized event is skipped, so the watch moves past it instead of stopping on it.
            if (event && Buffer.byteLength(text) > 32_768)
              return yield* settle(row, {
                last_outcome: "skipped",
                last_output: "Event prompt exceeds 32 KiB",
                retry_at: null,
                ...advance(row, now, false, event, manual),
                time_updated: now,
              })
            const target = yield* promptTarget(row, action.to)
            // Only an unchanging timer prompt can be coalesced. Re-wake it in case the first wake was lost.
            if (!event && action.to.session && row.last_message_id && (yield* pending(row.last_message_id))) {
              yield* execution.wake(target)
              return yield* settle(row, {
                last_outcome: "skipped",
                retry_at: null,
                ...advance(row, yield* Clock.currentTimeMillis, false, undefined, manual),
                time_updated: now,
              })
            }
            return yield* admit(
              target,
              text,
              { last_output: deliverySummary(target, action.to.subagent) },
              false,
              yield* letterFor(row, action.to),
            )
          }

          case "code": {
            // The tools were authorized for the creating Session's agent and permissions, so a run needs that Session.
            const owner = row.session_id === null ? undefined : yield* existing(row.session_id)
            if (!owner)
              return yield* pauseWith(row, now, `The session that authorized this automation's tools no longer exists`)
            if (owner.projectID !== row.project_id)
              return yield* pauseWith(
                row,
                now,
                "The session that authorized this automation's tools moved to another project",
              )
            // Tool and code runs need a local session, the same as creating an automation from one.
            if (owner.location.workspaceID !== undefined)
              return yield* pauseWith(
                row,
                now,
                "The session that authorized this automation's tools runs in a workspace environment",
              )
            const fiber = yield* AutomationCode.run(owner, action, {
              automationID: row.id,
              messageID: SessionMessage.ID.make(id),
              state: row.state,
              now,
              runs: row.run_count,
              ...(event && { event: AutomationEvent.input(event) }),
              refuses: (now) => {
                const then = memory.get(SAID + row.id)
                // Made before this was kept: what its tools say today is what holds from now on.
                return then === undefined
                  ? Effect.as(memory.set(SAID + row.id, now), undefined)
                  : Effect.succeed(AutomationCode.worse(then, now))
              },
            }).pipe(inDirectory(row.directory), Effect.forkChild)
            yield* track(row.id, fiber)
            const outcome = yield* Fiber.join(fiber).pipe(
              // Stopped by a person: the program is interrupted where it runs, and the run says why it ended.
              Effect.catchCauseIf(
                (cause) => Cause.hasInterruptsOnly(cause),
                (cause) =>
                  Effect.gen(function* () {
                    const current = yield* find(row.id).pipe(
                      Effect.catchTag("Automation.NotFoundError", () => Effect.succeed(undefined)),
                    )
                    if (current?.last_outcome !== "stopped" || current.status === "active")
                      return yield* Effect.failCause(cause)
                    yield* stoppedRun(row, run)
                    return undefined
                  }),
              ),
            )
            if (outcome === undefined) return
            if (!outcome.ok && outcome.unavailable)
              return yield* settle(row, {
                last_outcome: "skipped",
                last_output: `skipped: ${outcome.error}`,
                retry_at: null,
                ...advance(row, yield* Clock.currentTimeMillis, false, event, manual),
                time_updated: now,
              })
            if (!outcome.ok && outcome.stop) return yield* pauseWith(row, now, outcome.error)
            if (!outcome.ok) return yield* codeFailed(row, run, dueAt, now, outcome, event, manual)

            const values = {
              ...(outcome.state !== undefined && { state: outcome.state }),
              failures: 0,
              last_output: outcome.output ?? null,
            }
            const send = outcome.send
            if (!send) return yield* complete(values, outcome.done)
            const sent = yield* promptTarget(row, send.to ?? { session: owner.id }).pipe(
              Effect.flatMap((target) =>
                admit(
                  target,
                  send.prompt,
                  {
                    ...values,
                    last_output: AutomationCode.handoffOutput(
                      deliverySummary(target, send.to?.subagent),
                      outcome.output,
                    ),
                  },
                  outcome.done,
                ),
              ),
              Effect.result,
            )
            if (Result.isFailure(sent)) {
              const error = sent.failure
              if (error instanceof InvalidError || error instanceof FileSystem.DirectoryNotFoundError)
                return yield* error
              return yield* codeFailed(
                row,
                run,
                dueAt,
                now,
                { ok: false, output: outcome.output, error: error.message },
                event,
                manual,
              )
            }
            return
          }
          default:
            return absurd<void>(action)
        }
      },
      (effect, row, now, _event?: AutomationEvent.Message, _manual?: boolean) => {
        const run = effect.pipe(
          Effect.catchTag("Automation.InvalidError", (error) => pauseWith(row, now, error.reason)),
        )
        // Counted until its result is written, not only while the script runs. A shell run counts itself in runShell.
        return row.action.type === "code" ? running(row.id, run) : run
      },
    )

    // The slot each timer waits with for memory, by its due time: that wait is ours, so it does not count as late.
    const waited = new Map<ID, number>()

    /** Runs one due automation after checking leadership, expiry and whether automations are enabled. */
    const runDue = Effect.fnUntraced(function* (row: Row, now: number) {
      const due = row.next_due_at
      if (due === null) return
      // Claimed for each run, not once per tick: the lease may have passed to another process since the tick began.
      if (!(yield* lease.claim(now))) return
      // A slot that only comes up late, after the automation expired (downtime, a retry), never runs.
      if (expired(row, now) && now - due >= LATE_AFTER && waited.get(row.id) !== due) {
        return yield* settle(row, {
          status: "done",
          next_due_at: null,
          last_outcome: "expired",
          retry_at: null,
          time_updated: now,
        })
      }
      // Asked before the settings are, which would open the folder.
      if (now - due < MemoryLevel.WAITS && (yield* MemoryLevel.full)) {
        waited.set(row.id, due)
        return yield* settle(row, { retry_at: now + MINUTE, time_updated: now })
      }
      if (!(yield* settings(row.directory)).enabled) {
        // Reading config boots the location, so check again in an hour rather than every tick. The row keeps its
        // due time, so once automations are enabled it catches up like any missed slot.
        yield* settle(row, { last_outcome: "disabled", retry_at: now + DISABLED_RETRY, time_updated: now })
        return
      }
      return yield* runAction(row, now)
    })

    const tickAt = Effect.fnUntraced(function* (from: number) {
      const eligible = and(
        eq(AutomationTable.status, "active"),
        lte(AutomationTable.next_due_at, from),
        or(isNull(AutomationTable.retry_at), lte(AutomationTable.retry_at, from)),
      )
      const due = yield* db
        .select({ id: AutomationTable.id })
        .from(AutomationTable)
        .where(eligible)
        .orderBy(asc(AutomationTable.next_due_at))
        .all()
        .pipe(Effect.orDie)
      yield* Effect.forEach(
        due,
        Effect.fnUntraced(function* ({ id }) {
          // Selection isn't admission: a timer queued behind slow actions can be paused, removed or rescheduled.
          const row = yield* db
            .select()
            .from(AutomationTable)
            .where(and(eq(AutomationTable.id, id), eligible))
            .get()
            .pipe(Effect.orDie)
          if (!row) return
          const now = yield* Clock.currentTimeMillis
          yield* runDue(row, now).pipe(
            Effect.catchCause((cause) => {
              if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
              const error = Cause.squash(cause)
              // The folder (e.g. a removed worktree) is gone; pause rather than retrying every 5 minutes.
              if (error instanceof FileSystem.DirectoryNotFoundError)
                return pauseWith(row, now, `Directory no longer exists: ${error.directory}`)
              // Back off rather than retrying a failing run on every tick.
              return Effect.logWarning("automation failed to run", { automationID: row.id, cause }).pipe(
                Effect.andThen(
                  settle(row, {
                    last_outcome: "failed",
                    last_output: error instanceof Error ? error.message : String(error),
                    retry_at: now + FAILED_RETRY,
                    time_updated: now,
                  }),
                ),
              )
            }),
          )
        }),
        { discard: true, concurrency: due.length > 1 ? TICK_CONCURRENCY : 1 },
      )
    }, Effect.withSpan("Automation.tick"))

    const tick = Effect.flatMap(Clock.currentTimeMillis, tickAt)

    // Rows due by `from` that could not run (a failed prompt, a retry_at not yet reached) are rechecked after at most
    // MAX_SLEEP, not in a spin.
    const nextWake = Effect.fnUntraced(function* (from: number) {
      const row = yield* db
        .select({ at: min(AutomationTable.next_due_at) })
        .from(AutomationTable)
        .where(and(eq(AutomationTable.status, "active"), gt(AutomationTable.next_due_at, from)))
        .get()
        .pipe(Effect.orDie)
      if (row?.at == null) return MAX_SLEEP
      return Math.max(0, Math.min(MAX_SLEEP, row.at - (yield* Clock.currentTimeMillis)))
    })

    // A crash between admission and a Session claiming the work can lose the wake. Each automation records only its
    // last admission, not earlier pending children. Inbox IDs and metadata supplied by callers are not run receipts.
    // Such a wake is minutes old and its Session claimed nothing. An older prompt, or one behind a turn that was cut
    // off, waits for its person: a start wakes no old chat.
    const rewake = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const rows = yield* db
        .selectDistinct({ sessionID: SessionInboxTable.session_id, admitted: SessionInboxTable.time_created })
        .from(AutomationTable)
        .innerJoin(SessionInboxTable, eq(SessionInboxTable.id, AutomationTable.last_message_id))
        .innerJoin(SessionTable, eq(SessionTable.id, SessionInboxTable.session_id))
        .where(isNull(SessionTable.time_suspended))
        .all()
        .pipe(Effect.orDie)
      yield* Effect.forEach(
        new Set(rows.filter((row) => SessionRecent.isRecent(row.admitted, now)).map((row) => row.sessionID)),
        (id) => execution.wake(id),
        { discard: true },
      )
    })

    const hasActiveRows = (timersOnly = false) =>
      db
        .select({ id: AutomationTable.id })
        .from(AutomationTable)
        .where(
          and(eq(AutomationTable.status, "active"), timersOnly ? isNotNull(AutomationTable.next_due_at) : undefined),
        )
        .limit(1)
        .get()
        .pipe(
          Effect.orDie,
          Effect.map((row) => row !== undefined),
        )

    const ownerID = randomUUID()
    // Claim once on startup even with nothing active: a finished automation may have left a prompt pending.
    let asked = false
    let leadership: "unchecked" | "leader" | "follower" = "unchecked"

    const lease = yield* LeaderLease.make({ key: LEADER_KEY, owner: ownerID, ttl: LEADER_TTL })

    const releaseLeader = Effect.gen(function* () {
      yield* FiberMap.clear(watches)
      leadership = "follower"
      yield* lease.release
    })

    const heartbeat = Clock.currentTimeMillis.pipe(
      Effect.flatMap(lease.claim),
      Effect.ignore,
      Effect.schedule(Schedule.spaced(LEADER_TTL / 3)),
    )

    // Re-check the original placement and the resource-specific grant before opening a stream or running an action.
    const checkWatch = Effect.fnUntraced(function* (row: Row, server: string) {
      const owner = row.session_id === null ? undefined : yield* existing(row.session_id)
      if (
        !owner ||
        owner.projectID !== row.project_id ||
        owner.location.directory !== row.directory ||
        owner.location.workspaceID !== undefined
      )
        return yield* new InvalidError({
          reason: "The session that authorized this watch moved or was deleted",
        })
      const action = "openrho_watch_mcp_event"
      yield* Effect.gen(function* () {
        yield* Plugin.awaitActivation
        const agents = yield* Agent.Service
        const agent = yield* agents.select(owner.agent)
        if (!agent.info || agent.id !== row.event_position?.agent)
          return yield* new InvalidError({
            reason: "The session agent that authorized this watch changed",
          })
        const permission = yield* Permission.Service
        yield* permission
          .assert({
            action,
            resources: [server],
            sessionID: owner.id,
            agent: agent.id,
          })
          .pipe(Effect.provideService(Permission.Unattended, [{ action, resource: server, effect: "allow" }]))
      }).pipe(inDirectory(row.directory))
    })

    // Like a timer, a watch where automations are off stays active and is checked again later. It starts from now
    // when it reopens, so nothing that happened while it was off runs.
    const disableWatch = (row: Row, now: number) =>
      settle(row, {
        last_outcome: "disabled",
        retry_at: now + DISABLED_RETRY,
        event_position: row.event_position && { ...row.event_position, cursor: null },
        time_updated: now,
      })

    const expireWatch = (row: Row, now: number) =>
      settle(row, {
        status: "done",
        last_outcome: "expired",
        time_updated: now,
      })

    const watch = Effect.fnUntraced(function* (id: ID, expires: number | null) {
      // Expiry stops admission, but cannot cut a delivery between its inbox write and cursor commit.
      const delivery = yield* Semaphore.make(1)
      const expire = Effect.gen(function* () {
        yield* expireWatch(yield* find(id), yield* Clock.currentTimeMillis)
      })
      const open = Effect.gen(function* () {
        const row = yield* find(id)
        const trigger = row.trigger
        if (row.status !== "active" || trigger.type !== "event") return Stream.empty
        const now = yield* Clock.currentTimeMillis
        if (row.expires_at !== null && now >= row.expires_at) return Stream.fromEffectDrain(expireWatch(row, now))
        if (!(yield* settings(row.directory)).enabled) return Stream.fromEffectDrain(disableWatch(row, now))
        yield* checkWatch(row, trigger.server)
        const position = row.event_position
        if (!position)
          return yield* new InvalidError({
            reason: "No authorized event watch",
          })
        const stream = yield* AutomationEvent.follow(trigger, { cursor: position.cursor ?? null, seen: [] }).pipe(
          inDirectory(row.directory),
        )
        return stream.pipe(
          Stream.takeWhileEffect(
            Effect.fnUntraced(function* (update) {
              if (update.type === "pending") return true
              const current = yield* find(id)
              const at = yield* Clock.currentTimeMillis
              if (current.status !== "active" || !(yield* lease.claim(at))) return false
              if (current.expires_at !== null && at >= current.expires_at) {
                yield* expireWatch(current, at)
                return false
              }
              if (!(yield* settings(current.directory)).enabled) {
                yield* disableWatch(current, at)
                return false
              }
              yield* checkWatch(current, trigger.server)
              if (update.type === "position") {
                yield* settle(current, {
                  event_position: { ...position, ...current.event_position, cursor: update.position.cursor },
                })
                return true
              }
              yield* runAction(current, at, update).pipe(
                Effect.catchIf(
                  (error) => !(error instanceof FileSystem.DirectoryNotFoundError),
                  (error) =>
                    settle(current, {
                      last_outcome: "failed",
                      last_output: AutomationCode.boundedOutput(error.message),
                      retry_at: null,
                      ...advance(current, at, false, update),
                      time_updated: at,
                    }),
                ),
              )
              return (yield* find(id)).status === "active"
            }, delivery.withPermit),
          ),
        )
      }).pipe(Stream.unwrap, Stream.runDrain)
      const run =
        expires === null
          ? open
          : Effect.raceFirst(
              open,
              Effect.gen(function* () {
                yield* Effect.sleep(Math.max(0, expires - (yield* Clock.currentTimeMillis)))
                yield* delivery.withPermit(expire)
              }),
            )
      yield* run.pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.interrupt
            : Effect.gen(function* () {
                const reason = Cause.squash(cause)
                const row = yield* find(id)
                if (row.status === "active")
                  yield* pauseWith(
                    row,
                    yield* Clock.currentTimeMillis,
                    (reason instanceof Error ? reason.message : String(reason)).slice(0, 1024),
                  )
              }),
        ),
        Effect.catchTag("Automation.NotFoundError", () => Effect.void),
      )
    })

    // The lease/doorbell loop also sees changes from other processes. It never polls a producer for events.
    const reconcileWatches = Effect.fnUntraced(function* (now: number) {
      const active = yield* db
        .select()
        .from(AutomationTable)
        .where(
          and(
            eq(AutomationTable.status, "active"),
            isNull(AutomationTable.next_due_at),
            or(isNull(AutomationTable.retry_at), lte(AutomationTable.retry_at, now)),
          ),
        )
        .all()
        .pipe(Effect.orDie)
      const ids = new Set(active.map((row) => row.id))
      for (const [id] of Array.from(watches)) if (!ids.has(id)) yield* FiberMap.remove(watches, id)
      for (const row of active) {
        // An open watch whose directory turned automations off closes now, not on its next event. Its directory is
        // already loaded, so reading its config is cheap.
        if (yield* FiberMap.has(watches, row.id)) {
          // A missing directory is left to the watch, which pauses on it.
          const enabled = yield* settings(row.directory).pipe(
            Effect.map((config) => config.enabled),
            Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(true)),
          )
          if (enabled) continue
          yield* FiberMap.remove(watches, row.id)
          yield* disableWatch(row, now)
          continue
        }
        yield* FiberMap.run(watches, row.id, watch(row.id, row.expires_at), { onlyIfMissing: true })
      }
      return active.length
    })

    /** Sleeps until the doorbell rings (an automation was created or resumed) or MAX_SLEEP passes. */
    const idle = doorbell.await.pipe(Effect.timeoutOption(MAX_SLEEP))

    const loop = Effect.gen(function* () {
      yield* doorbell.close
      const active = yield* hasActiveRows()
      if (!active && leadership !== "unchecked") {
        if (leadership === "leader") yield* releaseLeader
        return yield* idle
      }
      const now = yield* Clock.currentTimeMillis
      if (!(yield* lease.claim(now))) {
        yield* FiberMap.clear(watches)
        leadership = "follower"
        return yield* idle
      }
      if (leadership !== "leader") {
        leadership = "leader"
        // Once: later on, a run that waits here is waiting for real.
        if (!asked) yield* askAgain(isNotNull(AutomationTable.id))
        asked = true
        yield* rewake.pipe(Effect.catchCause((cause) => Effect.logError("automation rewake failed", { cause })))
      }
      if (!active) {
        yield* releaseLeader
        return yield* idle
      }
      // No timer tick or next-slot query for event-only databases; timer-only databases need no extra probe.
      if ((yield* reconcileWatches(now)) > 0 && !(yield* hasActiveRows(true))) return yield* idle
      yield* Effect.scoped(
        Effect.forkScoped(heartbeat).pipe(
          Effect.andThen(
            tickAt(now).pipe(Effect.catchCause((cause) => Effect.logError("automation tick failed", { cause }))),
          ),
        ),
      )
      if (!(yield* hasActiveRows())) {
        yield* releaseLeader
        return yield* idle
      }
      const wait = yield* nextWake(now)
      if (wait > 0) yield* doorbell.await.pipe(Effect.timeoutOption(wait))
    })

    // A storage failure (a full disk, a lock held past busy_timeout) dies inside the loop's own queries. Log it and try
    // again after MAX_SLEEP instead of ending the scheduler for the life of the process. A failure that races shutdown
    // carries an interrupt too, and still stops the loop.
    const run = Effect.forever(
      loop.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterrupts(cause),
          (cause) =>
            Effect.logError("automation scheduler failed", { cause }).pipe(Effect.andThen(Effect.sleep(MAX_SLEEP))),
        ),
      ),
    ).pipe(Effect.ensuring(releaseLeader))

    const resolveZone = (tz: string | undefined) => {
      if (tz === undefined) return Effect.succeed(DateTime.zoneMakeLocal())
      return Option.match(DateTime.zoneMakeNamed(tz), {
        onNone: () => Effect.fail(new InvalidError({ reason: `Unknown time zone: ${tz}` })),
        onSome: Effect.succeed,
      })
    }

    /** The trigger as stored, with a relative `at` fixed to an instant, and its first due time. */
    const firstDue = Effect.fnUntraced(function* (
      trigger: Trigger,
      action: ActionInput,
      zone: DateTime.TimeZone,
      now: number,
    ) {
      switch (trigger.type) {
        case "event":
          return { trigger, due: null }
        case "at": {
          const at = parseTime(trigger.at, zone, now)
          if (Option.isNone(at)) return yield* new InvalidError({ reason: `Invalid time: ${trigger.at}` })
          if (at.value <= now) return yield* new InvalidError({ reason: `Time is in the past: ${trigger.at}` })
          const stored: Trigger = RELATIVE.test(trigger.at.trim())
            ? { ...trigger, at: new Date(at.value).toISOString() }
            : trigger
          return { trigger: stored, due: at.value }
        }
        case "every": {
          const every = yield* duration(trigger.every)
          const code = action.type === "code"
          if (every < (code ? MIN_CODE_INTERVAL : MIN_PROMPT_INTERVAL)) {
            return yield* new InvalidError({
              reason: code ? "every must be at least 15 seconds" : "every must be at least 1 minute",
            })
          }
          return { trigger, due: now + every }
        }
        case "cron": {
          const cron = Cron.parse(trigger.cron, zone)
          if (Result.isFailure(cron)) return yield* new InvalidError({ reason: cron.failure.message })
          if (cron.success.seconds.size !== 1)
            return yield* new InvalidError({ reason: "cron must run at most once a minute" })
          const next = nextCron(cron.success, now)
          if (next === undefined) return yield* new InvalidError({ reason: `cron never runs: ${trigger.cron}` })
          return { trigger, due: next }
        }
        default:
          return absurd<{ trigger: Trigger; due: number | null }>(trigger)
      }
    })

    /** Resolves a prompt target or authorizes an unattended action. */
    const resolveAction = Effect.fnUntraced(function* (
      id: ID,
      input: CreateInput,
      owner: SessionSchema.Info | undefined,
      trigger: Trigger,
      directory: string,
      projectID: ProjectID,
      invocation?: Invocation,
    ) {
      const action = input.action
      switch (action.type) {
        case "prompt": {
          const to = action.to ?? (owner === undefined ? undefined : { session: owner.id })
          if (to === undefined)
            return yield* new InvalidError({ reason: "A prompt action needs `to` when there is no session" })
          // Another project's Session is out of reach, as it is for the automation tools.
          const target = to.session === undefined ? undefined : yield* sessions.get(to.session)
          if (target !== undefined && target.projectID !== projectID)
            return yield* new InvalidError({ reason: `Session ${to.session} is in another project` })
          if (target !== undefined && owner !== undefined) yield* otherHelper(owner.id, target)
          if (to.session !== undefined && owner !== undefined && invocation && to.session !== owner.id)
            yield* Effect.gen(function* () {
              yield* Plugin.awaitActivation
              yield* SessionLetter.allowed(yield* Permission.Service, invocation, to.session!, {
                chat: target?.title ?? to.session!,
                message: action.prompt,
              })
            }).pipe(
              inDirectory(directory),
              Effect.catchTag("SessionLetter.RefusedError", (error) => new InvalidError({ reason: error.message })),
            )
          if (to.subagent !== undefined) {
            // The child of each run hangs off the creating Session.
            if (owner === undefined)
              return yield* new InvalidError({ reason: "A prompt to a subagent needs a session to be its parent" })
            yield* subagent(owner, to.subagent, invocation, to.model)
          }
          return { type: "prompt" as const, prompt: action.prompt, to }
        }
        case "shell": {
          if (!owner) return yield* new InvalidError({ reason: "A shell action needs a session" })
          yield* AutomationShell.authorize(owner, input.name, trigger, action, invocation).pipe(
            instances.provide(owner),
            Effect.mapError((error) => (typeof error === "string" ? new InvalidError({ reason: error }) : error)),
          )
          return action
        }
        case "code": {
          // Tool permissions are asked in, and checked against, the creating Session.
          if (owner === undefined) return yield* new InvalidError({ reason: "A code action needs a session" })
          const code = { type: "code" as const, code: action.code, args: action.args }
          const said = yield* AutomationCode.authorize(owner, input.name, trigger, code, invocation).pipe(
            inDirectory(directory),
            Effect.mapError((error) => (typeof error === "string" ? new InvalidError({ reason: error }) : error)),
          )
          yield* memory.set(SAID + id, said)
          return code
        }
        default:
          return absurd<Action>(action)
      }
    })

    const carry = Effect.fnUntraced(function* (which: SQL | undefined) {
      const rows = yield* db
        .select()
        .from(AutomationTable)
        .where(which)
        .orderBy(asc(AutomationTable.time_created), asc(AutomationTable.id))
        .all()
        .pipe(Effect.orDie)
      const runs = yield* db
        .select()
        .from(AutomationRunTable)
        .where(
          inArray(
            AutomationRunTable.automation_id,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(AutomationRunTable.automation_id), asc(AutomationRunTable.run))
        .all()
        .pipe(Effect.orDie)
      return {
        automations: rows.map(({ project_id: _, away, ...row }) => ({
          ...row, // A run that ended while it was held has the last word.
          status: away && row.status === "paused" ? away.was : row.status,
        })),
        runs,
      }
    })
    return Service.of({
      create: Effect.fn("Automation.create")(function* (input, invocation) {
        const owner = input.sessionID === undefined ? undefined : yield* sessions.get(input.sessionID)
        // Every action type outlives its creating session and runs against this server, so a session
        // confined to a workspace environment may not create one.
        if (owner?.location.workspaceID !== undefined)
          return yield* new InvalidError({
            reason: "Create an automation from a local session, not one in a workspace environment",
          })
        const directory = owner?.location.directory ?? input.directory ?? os.homedir()
        if (!path.isAbsolute(directory))
          return yield* new InvalidError({ reason: `Directory must be an absolute path: ${directory}` })
        const missingDirectory = () =>
          Effect.fail(new InvalidError({ reason: `Directory does not exist: ${directory}` }))
        const config = yield* settings(directory).pipe(
          Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory),
        )
        if (!config.enabled) return yield* new DisabledError()
        if (input.trigger.type === "event") {
          const trigger = input.trigger
          if (!owner || !invocation)
            return yield* new InvalidError({
              reason: "Create an event automation from a tool call in a local session",
            })
          yield* Effect.gen(function* () {
            const agents = yield* Agent.Service
            const agent = yield* agents.select(owner.agent)
            if (!matchesAuthor(owner, agent.info, invocation))
              return yield* new InvalidError({
                reason: "Create the watch with the session's current agent",
              })
            const permission = yield* Permission.Service
            yield* permission.assert({
              ...invocation,
              action: "openrho_watch_mcp_event",
              resources: [trigger.server],
              metadata: { automation: input.name, trigger },
            })
            yield* AutomationEvent.check(trigger).pipe(
              Effect.mapError((error) => new InvalidError({ reason: error.message })),
            )
          }).pipe(inDirectory(directory), Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory))
        }
        const zone = yield* resolveZone(
          (input.trigger.type === "event" ? undefined : input.trigger.tz) ?? config.timezone,
        )
        const now = yield* Clock.currentTimeMillis
        const first = yield* firstDue(input.trigger, input.action, zone, now)
        const expiresAt =
          input.expires === undefined
            ? null
            : yield* Option.match(parseTime(input.expires, zone, now), {
                onNone: () => Effect.fail(new InvalidError({ reason: `Invalid time: ${input.expires}` })),
                onSome: Effect.succeed,
              })
        if (expiresAt !== null && (first.due ?? now) > expiresAt)
          return yield* new InvalidError({
            reason: "The automation expires before it first runs",
          })
        const projectID = owner?.projectID ?? (yield* projects.resolve(AbsolutePath.make(directory))).id
        const id = ID.create()
        const action = yield* resolveAction(id, input, owner, first.trigger, directory, projectID, invocation).pipe(
          Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory),
        )

        const row = yield* db
          .insert(AutomationTable)
          .values({
            id,
            project_id: projectID,
            session_id: owner?.id ?? null,
            directory,
            name: input.name,
            trigger: first.trigger,
            event_position: first.trigger.type === "event" && invocation ? { agent: invocation.agent } : null,
            tz: DateTime.zoneToString(zone),
            action,
            next_due_at: first.due,
            expires_at: expiresAt,
            time_created: now,
            time_updated: now,
          })
          .returning()
          .get()
          .pipe(Effect.orDie)
        yield* doorbell.open
        return info(row)
      }),
      list: Effect.fn("Automation.list")(function* (input) {
        if (input?.sessionID !== undefined) {
          const session = yield* sessions.get(input.sessionID)
          if (!(yield* visible(session.location.directory))) return yield* new DisabledError()
        }
        const directory = input?.directory
        if (directory !== undefined && !path.isAbsolute(directory))
          return yield* new InvalidError({ reason: `Directory must be an absolute path: ${directory}` })
        if (directory !== undefined && !(yield* visible(directory))) return yield* new DisabledError()
        // Reading ownership must not record a Project for a folder that was only asked about.
        const owner =
          directory === undefined
            ? undefined
            : (yield* projects.resolve(AbsolutePath.make(directory), { persist: false })).id
        const before = new Set(inflight.keys())
        const rows = yield* db
          .select()
          .from(AutomationTable)
          .where(
            and(
              input?.sessionID === undefined ? undefined : eq(AutomationTable.session_id, input.sessionID),
              input?.projectID === undefined ? undefined : eq(AutomationTable.project_id, input.projectID),
            ),
          )
          .orderBy(asc(AutomationTable.time_created), asc(AutomationTable.id))
          .all()
          .pipe(Effect.orDie)
        // A deleted folder may no longer resolve to its Project, so also match automations that ran there.
        const matching = rows.filter(
          (row) => directory === undefined || row.project_id === owner || row.directory === directory,
        )
        const shown = new Set(
          yield* Effect.filter(new Set(matching.map((row) => row.directory)), (item) => visible(item)),
        )
        return matching
          .filter((row) => shown.has(row.directory))
          .map((row) => toInfo(row, before.has(row.id) || inflight.has(row.id)))
      }),
      get: Effect.fn("Automation.get")(function* (id, options) {
        yield* findVisible(id, options?.projectID)
        // A run writes its result before it stops being counted: one counted before this read is told as running, so
        // "not running" never comes with the row from before the result.
        const before = inflight.has(id)
        const row = yield* find(id)
        return toInfo(row, before || inflight.has(id))
      }),
      pause: Effect.fn("Automation.pause")(function* (id) {
        const row = yield* findVisible(id)
        if (row.status !== "active") return info(row)
        yield* db
          .update(AutomationTable)
          .set({ status: "paused", time_updated: yield* Clock.currentTimeMillis })
          .where(and(eq(AutomationTable.id, id), eq(AutomationTable.status, "active")))
          .run()
          .pipe(Effect.orDie)
        if (row.trigger.type === "event") yield* FiberMap.remove(watches, id)
        return info(yield* find(id))
      }),
      stop: Effect.fn("Automation.stop")(function* (id) {
        const row = yield* findVisible(id)
        const now = yield* Clock.currentTimeMillis
        // A finished run's fiber stays in the set until the next one is tracked: it is not work to stop.
        const running = [...(fibers.get(id) ?? [])].filter((fiber) => fiber.pollUnsafe() === undefined)
        fibers.delete(id)
        // A prompt it admitted that nobody has read is still its run to stop.
        const waiting = row.last_message_id !== null && (yield* pending(row.last_message_id))
        // Paused first, and marked stopped before the kill: a run that loses its fiber reads that mark and says so.
        yield* db
          .update(AutomationTable)
          .set({
            status: "paused",
            retry_at: null,
            ...((running.length > 0 || waiting) && { last_outcome: "stopped", last_output: STOPPED }),
            time_updated: now,
          })
          .where(and(eq(AutomationTable.id, id), ne(AutomationTable.status, "done")))
          .run()
          .pipe(Effect.orDie)
        // A one-shot is done as soon as its run starts, and that run is still this person's to stop. A finished run
        // leaves nothing to stop, so what it said stays.
        if (running.length > 0 || waiting)
          yield* db
            .update(AutomationTable)
            .set({ last_outcome: "stopped", last_output: STOPPED, time_updated: now })
            .where(and(eq(AutomationTable.id, id), eq(AutomationTable.status, "done")))
            .run()
            .pipe(Effect.orDie)
        if (row.trigger.type === "event") yield* FiberMap.remove(watches, id)
        if (running.length > 0) yield* Fiber.interruptAll(running)
        // Taken back before anything read them: those runs spent nothing, and will never have an answer to count.
        const cancelled = yield* cancelAdmitted(row)
        if (cancelled.length > 0)
          yield* Effect.forEach(
            cancelled,
            (run) =>
              Effect.gen(function* () {
                // A run the row counted but the table lost still gets its place in the history.
                yield* recordRun(row, run, { at: row.last_run_at ?? now, outcome: "stopped" })
                yield* settleRun(row, run, "stopped", now, { spentNothing: true })
              }),
            { discard: true },
          )
        return info(yield* find(id))
      }),
      runHistory: Effect.fn("Automation.runHistory")(function* (id, options) {
        const row = yield* findVisible(id)
        const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200)
        // Read the answers nobody has read yet: one a restart left behind, or one that just finished.
        const open = yield* db
          .select()
          .from(AutomationRunTable)
          .where(and(eq(AutomationRunTable.automation_id, id), eq(AutomationRunTable.usage_known, false)))
          .orderBy(desc(AutomationRunTable.run))
          .limit(UNREAD_RUNS)
          .all()
          .pipe(Effect.orDie)
        yield* Effect.forEach(open, (run) => fillRun(row, run), { discard: true, concurrency: 4 })
        const rows = yield* db
          .select()
          .from(AutomationRunTable)
          .where(eq(AutomationRunTable.automation_id, id))
          .orderBy(desc(AutomationRunTable.run))
          .limit(limit)
          .all()
          .pipe(Effect.orDie)
        // Added up in the database: the page asks every few seconds, and a job on a minute has runs by the thousand.
        const sums = yield* db
          .select({
            count: sql<number>`count(*)`,
            first: min(AutomationRunTable.run),
            unknown: sql<number>`count(*) filter (where ${AutomationRunTable.usage_known} = 0)`,
            input: sql<number>`coalesce(sum(${AutomationRunTable.tokens_input}), 0)`,
            output: sql<number>`coalesce(sum(${AutomationRunTable.tokens_output}), 0)`,
            reasoning: sql<number>`coalesce(sum(${AutomationRunTable.tokens_reasoning}), 0)`,
            cacheRead: sql<number>`coalesce(sum(${AutomationRunTable.tokens_cache_read}), 0)`,
            cacheWrite: sql<number>`coalesce(sum(${AutomationRunTable.tokens_cache_write}), 0)`,
            cost: sql<number>`coalesce(sum(${AutomationRunTable.cost}), 0)`,
          })
          .from(AutomationRunTable)
          .where(eq(AutomationRunTable.automation_id, id))
          .get()
          .pipe(Effect.orDie)
        const count = sums?.count ?? 0
        // Runs the row counted but the table does not keep. Below the first kept run they came before costs were
        // kept; above it a run was lost after it was counted, so its spend is unknown.
        const missing = Math.max(0, row.run_count - count)
        const earlier = sums?.first == null ? missing : Math.min(missing, sums.first - 1)
        const unknown = (sums?.unknown ?? 0) + missing - earlier
        // Absent while one run's usage is not known, and when every run came before costs were kept: neither is "spent
        // nothing". A job that has not run yet has spent nothing.
        const total =
          sums && unknown === 0 && (count > 0 || earlier === 0)
            ? {
                tokens: {
                  input: sums.input,
                  output: sums.output,
                  reasoning: sums.reasoning,
                  cache: { read: sums.cacheRead, write: sums.cacheWrite },
                },
                cost: Money.USD.make(sums.cost),
              }
            : undefined
        return {
          runs: rows.map(toRun),
          ...(total && { total }),
          unknown,
          earlier,
        } satisfies Runs
      }),
      resume: Effect.fn("Automation.resume")(function* (id) {
        const row = yield* findVisible(id)
        if (row.status !== "paused" || row.away !== null) return info(row)
        const now = yield* Clock.currentTimeMillis
        // An `at` that fell due while paused runs once, late, unless it has expired; a repeating automation resumes at
        // its next slot.
        const next =
          row.next_due_at === null || row.next_due_at > now ? row.next_due_at : (following(row, now) ?? row.next_due_at)
        const done = (row.trigger.type !== "event" && (next === null || finished(row, next))) || expired(row, now)
        yield* db
          .update(AutomationTable)
          .set({
            status: done ? "done" : "active",
            next_due_at: done ? null : next,
            failures: 0,
            retry_at: null,
            time_updated: now,
          })
          .where(and(eq(AutomationTable.id, id), eq(AutomationTable.status, "paused")))
          .run()
          .pipe(Effect.orDie)
        yield* doorbell.open
        return info(yield* find(id))
      }),
      runNow: Effect.fn("Automation.runNow")(function* (id) {
        const row = yield* findVisible(id)
        if (row.away !== null) return yield* new InvalidError({ reason: AWAY })
        if (row.status !== "active")
          return yield* new InvalidError({ reason: "Resume the automation before running it" })
        // An event watch's action expects the event that triggered it.
        if (row.trigger.type === "event")
          return yield* new InvalidError({ reason: "An event automation runs only when its event arrives" })
        const now = yield* Clock.currentTimeMillis
        yield* runAction(row, now, undefined, true).pipe(
          Effect.catchCause((cause) => {
            if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
            const error = Cause.squash(cause)
            if (error instanceof FileSystem.DirectoryNotFoundError)
              return pauseWith(row, now, `Directory no longer exists: ${error.directory}`)
            return settle(row, {
              last_outcome: "failed",
              last_output: AutomationCode.boundedOutput(error instanceof Error ? error.message : String(error)),
              time_updated: now,
            })
          }),
        )
        return info(yield* find(id))
      }),
      hold: Effect.fn("Automation.hold")(function* (sessionIDs, move) {
        const mine = inArray(AutomationTable.session_id, [...sessionIDs])
        yield* db
          .update(AutomationTable)
          .set({
            // The status it had, read by the statement that takes it, so a run that ends now is not lost.
            away: sql`json_object('move', ${move}, 'was', ${AutomationTable.status})`,
            status: sql`case when ${AutomationTable.status} = 'active' then 'paused' else ${AutomationTable.status} end`,
          })
          .where(and(mine, isNull(AutomationTable.away)))
          .run()
          .pipe(Effect.orDie)
        const carried = yield* carry(and(mine, sql`json_extract(${AutomationTable.away}, '$.move') = ${move}`))
        const ids = carried.automations.map((item) => item.id)
        yield* Effect.forEach(ids, (id) => FiberMap.remove(watches, id), { discard: true })
        // Running, or waiting for a person's yes.
        return { carried, busy: ids.filter((id) => inflight.has(id) || held.has(id)) }
      }),
      carried: Effect.fn("Automation.carried")((sessionIDs) =>
        carry(inArray(AutomationTable.session_id, [...sessionIDs])),
      ),
      place: Effect.fn("Automation.place")(function* (carried, to) {
        const ids = carried.automations.map((item) => item.id)
        const unknown = carried.runs.some((run) => !ids.includes(run.automation_id))
        if (unknown) return yield* new InvalidError({ reason: "A run came without its automation" })
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const here = yield* tx.select().from(AutomationTable).where(inArray(AutomationTable.id, ids)).all()
              if (here.some((row) => row.away?.move !== to.move))
                return yield* new InvalidError({ reason: "An automation with this name tag is already at work here" })
              // Those that arrive, and those deleted where they were: both leave their old rows.
              const old = (yield* tx
                .select({ id: AutomationTable.id })
                .from(AutomationTable)
                .where(sql`json_extract(${AutomationTable.away}, '$.move') = ${to.move}`)
                .all()).map((row) => row.id)
              yield* tx.delete(AutomationRunTable).where(inArray(AutomationRunTable.automation_id, old)).run()
              yield* tx.delete(AutomationTable).where(inArray(AutomationTable.id, old)).run()
              for (const item of carried.automations)
                yield* tx
                  .insert(AutomationTable)
                  .values({
                    ...item,
                    project_id: to.projectID,
                    directory: to.directory(item.directory),
                    status: item.status === "active" ? "paused" : item.status,
                    away: { move: to.move, was: item.status },
                  })
                  .run()
              for (const run of carried.runs) yield* tx.insert(AutomationRunTable).values(run).run()
            }),
          )
          .pipe(Effect.catchIf((error) => !(error instanceof InvalidError), Effect.die))
      }),
      release: Effect.fn("Automation.release")(function* (move) {
        yield* db
          .update(AutomationTable)
          .set({
            // A run that ended while it was held has the last word.
            status: sql`case when ${AutomationTable.status} = 'paused' then json_extract(${AutomationTable.away}, '$.was') else ${AutomationTable.status} end`,
            away: null,
          })
          .where(sql`json_extract(${AutomationTable.away}, '$.move') = ${move}`)
          .run()
          .pipe(Effect.orDie)
        yield* doorbell.open
      }),
      remove: Effect.fn("Automation.remove")(function* (id) {
        const row = yield* findVisible(id)
        if (row.away !== null) return yield* new InvalidError({ reason: AWAY })
        yield* db.delete(AutomationRunTable).where(eq(AutomationRunTable.automation_id, id)).run().pipe(Effect.orDie)
        yield* db.delete(AutomationTable).where(eq(AutomationTable.id, id)).run().pipe(Effect.orDie)
        // Its fibers have nothing left to write to, so the map would only keep them for good.
        yield* Effect.sync(() => fibers.delete(id))
        yield* memory.remove(SAID + id)
        yield* FiberMap.remove(watches, id)
      }),
      enabled: (directory) => settings(directory).pipe(Effect.map((value) => value.enabled)),
      tick,
      waiting: hasActiveRows(),
      runs: Effect.sync(() => ({ running: [...inflight.values()].reduce((sum, count) => sum + count, 0), started })),
      run,
    })
  }),
)

export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = makeGlobalNode({
  service: Service,
  layer,
  deps: [
    Database.node,
    FSUtil.node,
    Session.node,
    SessionExecution.node,
    Project.node,
    LocationServiceMap.node,
    Instance.node,
    GuardMemory.node,
    Guard.node,
  ],
})
