export * as QuietCommands from "./quiet-commands.js"

/**
 * A chat ends clean. Every command a chat left running in the background holds its folder, and with it that folder's
 * helpers: hung connections did so for a day and more. So a chat that is put away ends its commands, and a command that
 * has said nothing and done nothing for hours, with nobody waiting for it, is asked about once and then ended.
 *
 * What was started to stay is left alone: a command that serves others (a dev server, a tunnel, a local database) stays
 * under Running, with Stop. So does whatever the person says to keep, everything on another computer, and every command
 * the system tells nothing about. A script is judged by all the commands it waits for, together.
 *
 * An end is the same stop as the person's own: three seconds to finish up, then what is left of it is killed.
 */
import { Event } from "@openrho/schema/job"
import { SessionEvent } from "@openrho/schema/session-event"
import type { Info } from "@openrho/schema/shell"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Duration, Effect, Layer, Option, Queue } from "effect"
import path from "node:path"
import { Bus } from "./bus.js"
import { Form } from "./form.js"
import { Job } from "./job.js"
import { LocationServiceMap } from "./location-service-map.js"
import { CommandLife } from "./rho/command-life.js"
import { Session } from "./session.js"
import { SessionExecution } from "./session/execution.js"
import type { SessionSchema } from "./session/schema.js"
import { SessionStore } from "./session/store.js"
import { Shell } from "./shell.js"

/** Less than this share of the time spent on the processor is a connection kept open or a loop that only waits. */
const WORKS_FROM = 0.01
/** A shorter look at the processor says nothing about a program that works in steps. */
const LOOK_FOR = 60_000
/** Moved between two looks: a slow copy is far above it, and what keeps a connection open far below. */
const MOVES_FROM = 1_000_000
const DEEPEST_CHAT = 16

export type Facts = {
  /** The chat, or the one it helps, was put away. */
  readonly archived: boolean
  /** The chat, or the one it helps, has a turn at work, which may be waiting for the command. */
  readonly working: boolean
  /** Said to keep, by the person. */
  readonly kept: boolean
  /** Asked, and not answered yet. */
  readonly asked: boolean
  /** Asked, and nobody answered in time. What it did meanwhile counts, so it is looked at again before it ends. */
  readonly unanswered?: boolean
  /** No output for this long, in milliseconds, and no work seen either. */
  readonly quiet: number
  /** What the system says about its programs now, once it was asked. */
  readonly life?: CommandLife.Life
  /** The look before this one, and how long ago that was. */
  readonly before?: { readonly cpu: number; readonly bytes: number; readonly programs: string; readonly ago: number }
}

/** `look` asks the system what the command's programs do; `alive` starts the count of quiet time again. */
export type Verdict = "leave" | "look" | "alive" | "ask" | "end"

export function decide(facts: Facts, limit: number): Verdict {
  if (facts.working || facts.kept) return "leave"
  if (!facts.archived && (facts.asked || facts.quiet < limit)) return "leave"
  if (!facts.archived && facts.before && facts.before.ago < LOOK_FOR) return "leave"
  if (!facts.life) return "look"
  if (facts.life.serves) return "alive"
  if (facts.archived) return "end"
  // Its chat goes on when it ends: a loop that waits for something is what the person left running.
  if (facts.life.waits) return "alive"
  if (!facts.before) return "look"
  // Workers that come and go take their time and their bytes with them, so less than before is work too.
  if (facts.life.programs !== facts.before.programs) return "alive"
  if (facts.life.cpu < facts.before.cpu || facts.life.bytes < facts.before.bytes) return "alive"
  if (facts.life.bytes - facts.before.bytes >= MOVES_FROM) return "alive"
  if (facts.life.cpu - facts.before.cpu >= facts.before.ago * WORKS_FROM) return "alive"
  return facts.unanswered ? "end" : "ask"
}

export class Service extends Context.Service<Service, {}>()("@openrho/QuietCommands") {}

type Watched = {
  /** How much each of its commands has written. */
  written: string
  since: number
  asked: boolean
  kept: boolean
  unanswered: boolean
  before?: { readonly cpu: number; readonly bytes: number; readonly programs: string; readonly at: number }
}

/** A command in the background, or a script in the background with the commands it waits for. */
type Held = Extract<Job.Recovery, { kind: "shell" | "codemode" }>

const idOf = (job: Held) => (job.kind === "shell" ? job.shellID : job.jobID)

const words = (commands: readonly Info[]) => {
  const text = commands.map((info) => info.command).join("\n")
  return text.length > 200 ? `${text.slice(0, 200).toWellFormed()}…` : text
}

export function layer(
  options: {
    /** How long a command says and does nothing before the person is asked. */
    readonly quiet?: Duration.Input
    /** How long the question waits for an answer. */
    readonly answer?: Duration.Input
    readonly sweep?: Duration.Input
    readonly look?: (pid: number) => Promise<CommandLife.Life | undefined>
  } = {},
) {
  return Layer.effect(
    Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const jobs = yield* Job.Service
      const store = yield* SessionStore.Service
      const sessions = yield* Session.Service
      const execution = yield* SessionExecution.Service
      const locations = yield* LocationServiceMap.Service
      const scope = yield* Effect.scope
      const limit = Duration.toMillis(Duration.fromInputUnsafe(options.quiet ?? "3 hours"))
      const answer = options.answer ?? "3 hours"
      const look = options.look ?? ((pid: number) => CommandLife.look(pid))
      const watched = new Map<string, Watched>()
      const wake = yield* Queue.sliding<void>(1)

      const unsubscribe = yield* bus.listen((event) =>
        event.type === Event.Updated.type || event.type === SessionEvent.Archived.type
          ? Queue.offer(wake, undefined).pipe(Effect.asVoid)
          : Effect.void,
      )
      yield* Effect.addFinalizer(() => unsubscribe)

      const held = jobs.runningBackground.pipe(
        Effect.map((running) => running.filter((job): job is Held => job.kind === "shell" || job.kind === "codemode")),
      )

      // A helper's commands go with the chat it helps, and that chat's turn may be waiting for them.
      const chatOf = Effect.fnUntraced(function* (session: SessionSchema.Info) {
        const chat = { archived: false, working: false }
        let current: SessionSchema.Info | undefined = session
        for (let depth = 0; current && depth < DEEPEST_CHAT; depth++) {
          chat.archived ||= current.time.archived !== undefined
          chat.working ||= yield* execution.isActive(current.id)
          current = current.parentID ? yield* store.get(current.parentID) : undefined
        }
        return chat
      })

      // Only a folder that is loaded has its commands; a job that runs keeps its folder loaded.
      const place = Effect.fnUntraced(function* (session: SessionSchema.Info, job: Held) {
        const others = new Set((yield* held).flatMap((item) => (item.kind === "shell" ? [item.shellID] : [])))
        for (const context of yield* locations.cachedContexts(session.location)) {
          const shell = Context.getOption(context, Shell.Service)
          const forms = Context.getOption(context, Form.Service)
          if (Option.isNone(shell) || Option.isNone(forms)) continue
          const commands = (yield* shell.value.list()).filter((info) =>
            job.kind === "shell"
              ? info.id === job.shellID
              : info.metadata.sessionID === job.sessionID && !others.has(info.id),
          )
          if (commands.length > 0) return { shell: shell.value, forms: forms.value, commands }
        }
        return undefined
      })
      type Place = NonNullable<Effect.Success<ReturnType<typeof place>>>

      const written = (found: Place) =>
        Effect.forEach(found.commands, (info) =>
          found.shell.output(info.id, { limit: 0 }).pipe(Effect.map((output) => `${info.id} ${output.size}`)),
        ).pipe(
          Effect.map((sizes) => sizes.join(" ")),
          Effect.orElseSucceed(() => undefined),
        )

      // All of its commands at once; one the system tells nothing about leaves the whole job alone.
      const lookAt = (pids: readonly number[]) =>
        Effect.promise(async () => {
          const lives = (await Promise.all(pids.map((pid) => look(pid)))).filter((life) => life !== undefined)
          if (lives.length < pids.length) return undefined
          return {
            cpu: lives.reduce((sum, life) => sum + life.cpu, 0),
            bytes: lives.reduce((sum, life) => sum + life.bytes, 0),
            serves: lives.some((life) => life.serves),
            programs: lives.map((life) => life.programs).join(" "),
            waits: lives.some((life) => life.waits),
          }
        })

      // Quietly: a notice would start a turn, on whatever model the chat has, for a command nobody waits for. The chat
      // reads it with its next message instead.
      const end = Effect.fnUntraced(function* (job: Held, commands: readonly Info[], why: string) {
        const ended = yield* jobs.cancel(idOf(job), { quiet: true })
        watched.delete(idOf(job))
        if (ended?.status !== "cancelled") return
        yield* Effect.logInfo("background command ended", { id: idOf(job), sessionID: job.sessionID, why })
        yield* sessions
          .synthetic({
            sessionID: job.sessionID,
            description: words(commands),
            text: `${job.kind === "shell" ? "The background command" : "The background script"} ${idOf(job)} was ended: ${why}. Start it again if it is still needed.\n\n${words(commands)}`,
            resume: false,
          })
          .pipe(Effect.ignore)
      })

      const ask = Effect.fnUntraced(function* (job: Held, found: Place, entry: Watched) {
        const settled = yield* found.forms
          .ask({
            sessionID: job.sessionID,
            title: "Still needed?",
            fields: [
              {
                key: "keep",
                type: "string",
                title: words(found.commands),
                description: `This command has said and done nothing for ${Duration.format(Duration.minutes(Math.round(limit / 60_000)))}. Without an answer it is ended in ${Duration.format(Duration.fromInputUnsafe(answer))}.`,
                required: true,
                custom: false,
                options: [
                  { value: "end", label: "End it" },
                  { value: "keep", label: "Keep it running" },
                ],
              },
            ],
          })
          .pipe(
            Effect.timeoutOption(answer),
            // Ended by itself, or with its chat: the question goes.
            Effect.raceFirst(jobs.wait({ id: idOf(job) }).pipe(Effect.as("ended" as const))),
          )
        if (settled === "ended") return
        // It stays quiet since when it was, so the next looks decide.
        if (Option.isNone(settled)) {
          entry.unanswered = true
          return
        }
        entry.since = yield* Clock.currentTimeMillis
        if (settled.value.status === "answered" && settled.value.answer.keep === "end")
          return yield* end(job, found.commands, "the person said it is not needed")
        // Closing the question says nothing about ending it.
        entry.kept = true
      })

      const check = Effect.fnUntraced(function* (job: Held) {
        const id = idOf(job)
        const session = yield* store.get(job.sessionID)
        if (!session || session.location.workspaceID !== undefined) return
        const found = yield* place(session, job)
        if (!found) return
        // A command on another computer has a path that names it, and a process number that means nothing here.
        const pids = found.commands.flatMap((info) =>
          info.pid !== undefined && path.isAbsolute(info.file) ? [info.pid] : [],
        )
        if (pids.length < found.commands.length) return
        const size = yield* written(found)
        if (size === undefined) return
        const now = yield* Clock.currentTimeMillis
        const entry: Watched = watched.get(id) ?? {
          written: size,
          since: now,
          asked: false,
          kept: false,
          unanswered: false,
        }
        watched.set(id, entry)
        if (entry.written !== size) {
          entry.written = size
          entry.since = now
          entry.before = undefined
          entry.unanswered = false
        }
        const chat = yield* chatOf(session)
        // Whoever has a turn at work here is asked again, once it is quiet again.
        if (chat.working && entry.unanswered) {
          entry.since = now
          entry.before = undefined
          entry.unanswered = false
        }
        const facts: Facts = {
          ...chat,
          kept: entry.kept,
          asked: entry.asked,
          unanswered: entry.unanswered,
          quiet: now - entry.since,
        }
        if (decide(facts, limit) !== "look") return
        const life = yield* lookAt(pids)
        if (!life) return
        const verdict = decide(
          {
            ...facts,
            life,
            ...(entry.before ? { before: { ...entry.before, ago: now - entry.before.at } } : {}),
          },
          limit,
        )
        if (verdict === "look") entry.before = { cpu: life.cpu, bytes: life.bytes, programs: life.programs, at: now }
        if (verdict === "alive") {
          entry.since = now
          entry.before = undefined
          entry.unanswered = false
          // It served when its chat was put away, so it was started to stay.
          entry.kept = facts.archived
        }
        if (verdict === "end") {
          // The look takes seconds on Windows: the chat may be back, or at work, or the command may have spoken.
          const current = yield* store.get(job.sessionID)
          if (!current) return
          const now = yield* chatOf(current)
          if (now.working || now.archived !== facts.archived || (yield* written(found)) !== size) return
          yield* end(
            job,
            found.commands,
            facts.archived
              ? "its chat was put away"
              : "it had said and done nothing for hours and nobody answered whether to keep it",
          )
        }
        if (verdict === "ask") {
          entry.asked = true
          entry.before = undefined
          yield* ask(job, found, entry).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                entry.asked = false
              }),
            ),
            Effect.catchCause((cause) => {
              entry.since = now
              return Effect.logWarning("could not ask about a quiet command", { id, cause })
            }),
            Effect.forkIn(scope),
          )
        }
      }, Effect.scoped)

      // Armed only while a command runs in the background, so an idle engine stays asleep.
      yield* Effect.gen(function* () {
        while (true) {
          const running = yield* held
          const ids = new Set(running.map(idOf))
          for (const id of watched.keys()) if (!ids.has(id)) watched.delete(id)
          yield* Effect.forEach(
            running,
            (job) =>
              check(job).pipe(
                Effect.catchCause((cause) =>
                  Effect.logWarning("could not look at a background command", { id: idOf(job), cause }),
                ),
              ),
            { discard: true },
          )
          if (running.length === 0) yield* Queue.take(wake)
          else yield* Queue.take(wake).pipe(Effect.timeoutOption(options.sweep ?? "5 minutes"))
        }
      }).pipe(Effect.forkScoped({ startImmediately: true }))

      return Service.of({})
    }),
  )
}

export const node = makeGlobalNode({
  service: Service,
  layer: layer(),
  deps: [Bus.node, Job.node, LocationServiceMap.node, Session.node, SessionExecution.node, SessionStore.node],
})
