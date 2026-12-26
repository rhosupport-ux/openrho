export * as Permission from "./permission.js"

import { makeLocationNode } from "@openrho/util/effect/app-node"
import { isRecord } from "@openrho/util/record"
import path from "node:path"
import { Clock, Context, Deferred, Effect, Layer, Option, Schema, Scope, Stream } from "effect"
import { Guard as GuardSchema } from "@openrho/schema/guard"
import { Permission } from "@openrho/schema/permission"
import type { Tool } from "@openrho/schema/tool"
import { Global } from "@openrho/util/global"
import { Bus } from "./bus.js"
import { Config } from "./config.js"
import { Environment } from "./environment/index.js"
import { Guard } from "./guard.js"
import { GuardBig } from "./guard/big.js"
import { GuardJudge } from "./guard/judge.js"
import { GuardPurse } from "./guard/purse.js"
import { GuardLook } from "./guard/look.js"
import { GuardPlace } from "./guard/place.js"
import { GuardPrivate } from "./guard/private.js"
import { Hash } from "@openrho/util/hash"
import { Location } from "./location.js"
import { Machines } from "./machine/machines.js"
import { ManagedPolicy } from "./managed-policy.js"
import { Agent } from "./agent.js"
import { SessionErrors } from "./session/error.js"
import { SessionEvent } from "./session/event.js"
import { InteractionSettlement } from "./session/interaction-settlement.js"
import { SessionSchema } from "./session/schema.js"
import { SessionStore } from "./session/store.js"
import { PermissionPolicy } from "./permission/policy.js"
import { PermissionSaved } from "./permission/saved.js"
import { PluginHooks } from "./plugin/hooks.js"

export * as Policy from "./permission/policy.js"
const PermissionEffect = Permission.Effect
export { PermissionEffect as Effect }
export { Rule, Ruleset } from "@openrho/schema/permission"
const missingAgentPermissions: Permission.Ruleset = [{ action: "*", resource: "*", effect: "deny" }]

export const ID = Permission.ID
export type ID = typeof ID.Type

export const Source = Permission.Source
export type Source = typeof Source.Type

export const Request = Permission.Request
export type Request = typeof Request.Type

export const Reply = Permission.Reply
export type Reply = typeof Reply.Type

export interface AssertInput extends Omit<Request, "id" | "message"> {
  readonly id?: ID
  readonly agent?: Agent.ID
  /** Why this always waits for the person: no saved answer settles it and it offers none. A configured deny still wins. */
  readonly required?: string
  /** What the guard reads about this request. Never part of the request a client sees. */
  readonly facts?: Guard.Facts
  /** What a person allows here goes on later, with nobody there: "Just go" does not answer for that. */
  readonly later?: boolean
}

/** The requester fields of a permission request made by a tool call. */
export const invocation = (context: Pick<Tool.Context, "sessionID" | "agent" | "messageID" | "id">) => ({
  sessionID: context.sessionID,
  agent: context.agent,
  source: { type: "tool" as const, messageID: context.messageID, id: context.id },
})

export interface ReplyInput {
  readonly requestID: ID
  readonly reply: Reply
  readonly message?: string
  /** Where a yes holds, and how far it goes on another computer. */
  readonly answer?: Guard.Answer
}

export interface AskResult {
  readonly id: ID
  readonly effect: Permission.Effect
}

export { Event } from "@openrho/schema/permission"

/**
 * Rules that settle a request which would otherwise ask, for work nobody is present to answer, such as a schedule's
 * check. A request they do not allow is denied. Configured denies still win, as they are evaluated first.
 */
export const Unattended = Context.Reference<Permission.Ruleset | undefined>("@openrho/Permission/Unattended", {
  defaultValue: () => undefined,
})

export class DeclinedError extends Schema.TaggedError<DeclinedError>()("Permission.DeclinedError", {
  /** Nobody said no: the engine, or the folder's part of it, stopped while the question waited. */
  ended: Schema.optional(Schema.Literal(true)),
}) {}

export class CorrectedError extends Schema.TaggedError<CorrectedError>()("Permission.CorrectedError", {
  feedback: Schema.String,
}) {
  override get message() {
    return this.feedback
  }
}

export class BlockedError extends Schema.TaggedError<BlockedError>()("Permission.BlockedError", {
  rules: Permission.Ruleset,
  permission: Schema.String,
  resources: Schema.Array(Schema.String),
  reason: Schema.String.pipe(Schema.optional),
}) {
  override get message() {
    return this.reason ?? `Permission denied: ${this.permission}`
  }
}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Permission.NotFoundError", {
  requestID: ID,
}) {}

export class AlreadyExistsError extends Schema.TaggedError<AlreadyExistsError>()("Permission.AlreadyExistsError", {
  requestID: ID,
}) {
  override get message() {
    return `Permission request already pending: ${this.requestID}`
  }
}

export type Error = BlockedError | CorrectedError

export { type EvaluateOptions, ignoresCase, pathActions } from "./permission/policy.js"

/** Path case-sensitivity options for the enclosing Location and any paired machines. */
export const evaluateOptions = Effect.gen(function* () {
  const environment = Option.getOrUndefined(yield* Effect.serviceOption(Environment.Service))
  const location = Option.getOrUndefined(yield* Effect.serviceOption(Location.Service))
  const machines = Option.getOrUndefined(yield* Effect.serviceOption(Machines.Service))
  const isServerLocation =
    (!environment || environment.id === Environment.localID) && location?.workspaceID === undefined
  const caseInsensitive = locationCaseInsensitive(environment, location)
  const machineCaseInsensitive =
    isServerLocation && machines
      ? (machine: string) => machines.caseInsensitive(Environment.ID.make(machine))
      : undefined
  if (caseInsensitive === undefined && machineCaseInsensitive === undefined) return undefined
  return {
    ...(caseInsensitive !== undefined ? { caseInsensitive } : {}),
    ...(machineCaseInsensitive ? { machineCaseInsensitive } : {}),
  } satisfies PermissionPolicy.EvaluateOptions
})

function locationCaseInsensitive(environment?: Environment.Interface, location?: Location.Interface) {
  if (environment && !environment.local) return environment.caseInsensitive ?? environment.path === path.win32
  if (location?.workspaceID !== undefined) return false
  return environment?.caseInsensitive
}

/**
 * What "Allow always" saves for a web URL: its site, so approving one page doesn't allow every URL. Rules match the URL
 * as written, so the site is kept as written, with and without a path. The site ends where URL parsing ends it,
 * including at `\`, which parsers treat as `/`. A URL with credentials or whitespace in its site
 * (`https://example.com@evil.com` goes to evil.com) saves only itself. Rules treat `*` and `?` as wildcards, so a site
 * with either, such as `https://*`, gets no pattern, and neither does an unusual URL with either: no "Allow always".
 */
export function site(url: string) {
  const origin = /^https?:\/\/[^/\\?#@\s*]+(?=[/\\?#]|$)/i.exec(url)?.[0]
  if (origin) return [origin, `${origin}/*`]
  return /[*?]/.test(url) ? [] : [url]
}

export function evaluate(action: string, resource: string, ...rulesets: Permission.Ruleset[]): Permission.Rule {
  return PermissionPolicy.evaluate(PermissionPolicy.fromRules(...rulesets), action, resource)
}

/** True when every resource for `action` is denied; trailing narrow denies preserve a blanket deny while any `allow` or `ask` keeps the action reachable. */
export function isActionDenied(action: string, ...rulesets: Permission.Ruleset[]): boolean {
  return PermissionPolicy.isActionDenied(PermissionPolicy.fromRules(...rulesets), action)
}

export interface Interface {
  readonly close: Effect.Effect<void>
  readonly ask: (input: AssertInput) => Effect.Effect<AskResult, SessionErrors.NotFoundError | AlreadyExistsError>
  readonly assert: (input: AssertInput) => Effect.Effect<void, Error | SessionErrors.NotFoundError>
  /**
   * For a run whose rules were settled when it was set up: asks and waits when a person wants to be asked about what it
   * does now, as in the chat it belongs to.
   */
  readonly hold: (input: AssertInput) => Effect.Effect<void, Error | SessionErrors.NotFoundError>
  /** Whether `hold` would let this through without a question. */
  readonly free: (input: AssertInput) => Effect.Effect<boolean, SessionErrors.NotFoundError>
  /** Fails only when the rules deny the request; never asks the user. */
  readonly assertNotDenied: (input: AssertInput) => Effect.Effect<void, BlockedError | SessionErrors.NotFoundError>
  /** True only when the rules already allow the request; never asks the user. */
  readonly allows: (input: AssertInput) => Effect.Effect<boolean, SessionErrors.NotFoundError>
  readonly reply: (input: ReplyInput) => Effect.Effect<void, NotFoundError>
  readonly get: (id: ID) => Effect.Effect<Request | undefined>
  readonly forSession: (sessionID: SessionSchema.ID) => Effect.Effect<ReadonlyArray<Request>>
  readonly list: () => Effect.Effect<ReadonlyArray<Request>>
  /**
   * Marks `call` as made by `parent`, such as a call inside a Code Mode program. It has an ID of its own but no row,
   * so until the scope closes, requests naming it as their source show on `parent`'s row.
   */
  readonly nested: (call: Tool.CallID, parent: Tool.CallID) => Effect.Effect<void, never, Scope.Scope>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Permission") {}

/** The folders of OpenRho's own settings: XDG's, and the one the CLI is told to use when it differs. */
export const ownFolders = () =>
  Array.from(
    new Set(
      [Global.Path.config, ...(process.env.OPENRHO_CONFIG_DIR ? [process.env.OPENRHO_CONFIG_DIR] : [])].map(
        (folder) => path.resolve(folder),
      ),
    ),
  )

interface Pending {
  readonly request: Request
  readonly facts?: Guard.Facts
  /** Why this call asks every time: another card's "Always" does not answer it. */
  readonly required?: string
  readonly question?: Guard.Question
  readonly agent?: Agent.ID
  readonly deferred: Deferred.Deferred<void, DeclinedError | CorrectedError>
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const config = yield* Config.Service
    const location = yield* Location.Service
    const agents = yield* Agent.Service
    const sessions = yield* SessionStore.Service
    const saved = yield* PermissionSaved.Service
    const hooks = yield* PluginHooks.Service
    const guard = yield* Guard.Service
    const environment = Option.getOrUndefined(yield* Effect.serviceOption(Environment.Service))
    const options = yield* evaluateOptions
    const local = (!environment || environment.local) && location.workspaceID === undefined
    const look = local ? GuardLook.local(Global.Path.home) : { ...GuardLook.blind, real: undefined }
    const roots = Array.from(new Set([location.directory, location.project.directory])).map(
      (root) => look.real?.(root) ?? root,
    )
    const place = GuardPlace.make({
      folder: location.directory,
      roots,
      rules: environment?.path ?? path,
      exists: look.exists,
      ...(local
        ? {
            home: look.real?.(Global.Path.home) ?? Global.Path.home,
            real: look.real,
            scratch: GuardPlace.scratch(roots, look.real),
            vault: { folder: Global.Path.state, files: Global.Path.data },
          }
        : {}),
      own: local ? ownFolders() : [],
    })
    const pending = new Map<ID, Pending>()
    const parents = new Map<string, Tool.CallID>()
    let closed = false

    const close = Effect.gen(function* () {
      closed = true
      yield* Effect.forEach(Array.from(pending.values()), (item) =>
        bus
          .publish(Permission.Event.Replied, {
            sessionID: item.request.sessionID,
            requestID: item.request.id,
            reply: "reject",
          })
          .pipe(Effect.ensuring(Deferred.fail(item.deferred, new DeclinedError({ ended: true })))),
      )
      pending.clear()
    }).pipe(Effect.uninterruptible)
    yield* Effect.addFinalizer(() => close)

    const savedPolicy = Effect.fnUntraced(function* () {
      return PermissionPolicy.fromRules(
        (yield* saved.list({ projectID: location.project.id })).map(
          (item): Permission.Rule => ({
            action: item.action,
            resource: item.resource,
            effect: "allow",
          }),
        ),
      )
    })

    const configured = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, agentID?: Agent.ID) {
      const session = yield* sessions.get(sessionID)
      if (!session) return yield* new SessionErrors.NotFoundError({ sessionID })
      const agent = yield* agents.resolve(agentID ?? session.agent)
      return PermissionPolicy.fromRules(agent?.permissions ?? missingAgentPermissions, session.permissions ?? [])
    })

    const nested: Interface["nested"] = (call, parent) =>
      Effect.acquireRelease(
        // A call nested in a nested call shows on the row the outer one shows on.
        Effect.sync(() => void parents.set(call, parents.get(parent) ?? parent)),
        () => Effect.sync(() => void parents.delete(call)),
      )

    function row(source: AssertInput["source"]) {
      const parent = source && parents.get(source.id)
      return parent ? { ...source, id: parent } : source
    }

    /** Where the rules were settled earlier and only the guard still speaks. */
    const settled: Evaluated = { effect: "allow", policy: PermissionPolicy.empty }

    /** The rules first, then what a person wants to be asked about, whatever the rules allow. */
    const evaluateInput = (input: AssertInput) =>
      Effect.flatMap(evaluateRules(input), (result) => evaluateGuard(input, result))

    /** A big job's purse, read from the account; a model on this computer is free, so it is never a question. */
    const purse = (findings: readonly Guard.Finding[], sessionID: SessionSchema.ID, job?: GuardBig.Job) =>
      Effect.gen(function* () {
        const item = findings.find((one) => one.kind === "big")
        if (item?.big === undefined) return findings
        // The helpers' own model where the script names one, else the chat's. A job that names more than one model is
        // not known to run on this computer's: an unknown model is not a free one.
        if (job?.helpers?.local === true && item.big.makes === undefined)
          return findings.filter((one) => one.kind !== "big")
        const named = item.big.model?.split("/")[0]
        const chat = job?.helpers?.mixed === true ? undefined : (yield* sessions.get(sessionID))?.model?.providerID
        const read = yield* GuardPurse.read({
          provider: named ?? chat,
          pieces: item.big.makes !== undefined,
          job: item.key,
          ...(item.big.run === undefined ? {} : { run: item.big.run }),
          ...(item.big.price === undefined ? {} : { price: { usd: item.big.price, known: item.big.atLeast !== true } }),
        })
        // Not known who pays: the card says so.
        if (read === undefined) return findings
        if (read.kind === "local") return findings.filter((one) => one.kind !== "big")
        return findings.map((one) =>
          one.kind === "big" && one.big !== undefined
            ? { ...one, big: { ...one.big, ...GuardBig.purseFacts(read) } }
            : one,
        )
      })

    /** What was refused takes nothing of the plan. */
    const giveBack = (findings: readonly Guard.Finding[] | undefined) => {
      for (const item of findings ?? []) if (item.kind === "big") GuardPurse.release(item.key)
    }

    const evaluateGuard = Effect.fnUntraced(function* (input: AssertInput, result: Evaluated) {
      if (result.effect === "deny" || guard.off) return result
      const root = yield* guard.root(input.sessionID)
      const chosen = yield* guard.state(root)
      const state = input.later && chosen.now.mode === "go" ? { ...chosen, now: { mode: "big" as const } } : chosen
      // "Just go" never asks: also not for a rule that would, unless a rule or a plugin insists on a person.
      // Ringing is no step of the work: it takes the person's attention, so going without questions does not cover it.
      // Nor does it cover writing to or stopping another chat: words inside a chat can steer a model to that.
      const freely =
        state.now.mode === "go" &&
        result.effect === "ask" &&
        result.required !== true &&
        input.action !== "call" &&
        input.action !== "chat"
          ? { ...result, effect: "allow" as const }
          : result
      // Every script the command starts, as it is now: a yes is for these words and no others.
      const read = new Map<string, string | undefined>()
      const judged = GuardJudge.judge({
        action: input.action,
        resources: input.resources,
        facts: input.facts,
        mode: state.now.mode,
        place,
        look: {
          ...look,
          read: (path) => {
            const text = look.read(path)
            read.set(path, text === undefined ? undefined : Hash.sha256(text))
            return text
          },
        },
      })
      const opened = yield* purse(judged, input.sessionID, input.facts?.big?.job)
      const open = yield* guard.open({ root, folder: location.directory }, state, opened)
      // A call that asks every time offers no lasting yes: the next one would ask again all the same.
      const findings = result.required === true ? open.map((item) => ({ ...item, always: [] })) : open
      const unattended = yield* Unattended
      // The first time in a chat that the person's own mail, a key file or a server's content would reach a model
      // maker, they are told whose model reads it. A model on this computer reads it nowhere else, so it asks nothing.
      // A run nobody is present for is not told: its rules were settled when it was made, and it goes by them.
      const own = GuardPrivate.privateOf({ facts: input.facts, findings: opened })
      // "Just go" never asks, and a connector the person allowed asks only before it sends or deletes.
      const settledBefore =
        state.now.mode === "go" ||
        (own?.what === "mail" &&
          (yield* guard.grants()).some(
            (grant) =>
              grant.key === `connector:${own.target}` && Guard.reaches(grant, { root, folder: location.directory }),
          ))
      if (unattended === undefined && own && !settledBefore) {
        // Whose model reads it is the model of the chat making the call, not the chat that started it.
        const session = yield* sessions.get(input.sessionID)
        const model =
          (yield* sessions.lastModel(input.sessionID)) ??
          session?.model ??
          (yield* agents.resolve(input.agent ?? session?.agent))?.model
        // A model on this computer reads it nowhere else. A yes was for one model maker, not for every one.
        if ((!model || !GuardPrivate.atHome(model.providerID)) && !guard.told(root, model?.providerID ?? "")) {
          const question: Guard.Question = {
            mode: state.now.mode,
            findings,
            // Where a yes may hold for all of it; with nothing open there is nothing to allow for good.
            always:
              findings.length === 0
                ? []
                : findings
                    .map((item) => item.always)
                    .reduce((left, right) => left.filter((scope) => right.includes(scope))),
            folder: location.directory,
            asked: yield* Clock.currentTimeMillis,
            ...(input.facts?.shell === undefined ? {} : { command: input.facts.shell.command }),
            ...(input.facts?.why === undefined ? {} : { why: input.facts.why }),
            private: { ...own, model: model?.id ?? "", provider: model?.providerID ?? "" },
          }
          return {
            effect: "ask" as const,
            message: result.message,
            policy: result.policy,
            required: true,
            question,
            read,
          }
        }
      }
      if (opened.length === 0) return freely
      // A person's yes to this very thing also answers a rule that only asks, so nobody is asked twice.
      if (open.length === 0)
        return result.effect === "ask" && result.required !== true ? { ...result, effect: "allow" as const } : result
      if (unattended !== undefined) {
        // A person made this job and is not here: a big one goes on and says in the chat what it uses.
        // One that may spend dollars needs a yes like any purchase.
        const rest = open.filter((item) => item.kind !== "big" || GuardSchema.spends(item.big))
        if (rest.length === 0) {
          yield* guard.announce({ root, folder: location.directory }, open)
          return freely
        }
        // Approved tool by tool when the automation was made; a command it builds itself was never seen by anybody.
        const approved =
          rest.every((item) => item.kind === "connector" || item.kind === "change") &&
          PermissionPolicy.evaluateAll(
            PermissionPolicy.fromRules(unattended),
            input.action,
            input.resources,
            options,
          ) === "allow"
        if (!approved) giveBack(open)
        if (!approved)
          return {
            effect: "deny" as const,
            message: `This would ${rest[0]!.title}. That needs a person's yes, and nobody is present to give it`,
            policy: result.policy,
          }
        // Only a job that goes on is one the chat hears has started.
        yield* guard.announce({ root, folder: location.directory }, open)
        return result
      }
      const question: Guard.Question = {
        mode: state.now.mode,
        findings,
        always: findings
          .map((item) => item.always)
          .reduce((left, right) => left.filter((scope) => right.includes(scope))),
        folder: location.directory,
        asked: yield* Clock.currentTimeMillis,
        ...(input.facts?.shell === undefined ? {} : { command: input.facts.shell.command }),
        ...(input.facts?.why === undefined ? {} : { why: input.facts.why }),
      }
      return { effect: "ask" as const, message: result.message, policy: result.policy, required: true, question, read }
    })

    const evaluateRules = Effect.fnUntraced(function* (
      input: AssertInput,
    ): Effect.fn.Return<Evaluated, SessionErrors.NotFoundError> {
      const statements = ManagedPolicy.statements(yield* config.entries())
      const base = yield* configured(input.sessionID, input.agent)
      if (PermissionPolicy.evaluateAll(base, input.action, input.resources, options) === "deny")
        return { effect: "deny" as const, policy: base }
      const policy = ManagedPolicy.toolPolicy(statements, input, options)
      if (policy?.effect === "deny") return { effect: "deny" as const, message: policy.message, policy: base }
      const saveDenied = ManagedPolicy.saveDenied(statements, input, options)
      const effective = saveDenied ? base : PermissionPolicy.fallback(base, yield* savedPolicy())
      const ruled = PermissionPolicy.evaluateAll(effective, input.action, input.resources, options)
      // Ringing the person, and writing to or stopping another chat, need their own yes once: a file or a chat that
      // allows everything does not give it for them, their "always" does, and it is kept for that one caller or chat.
      const effect =
        (input.action === "call" || input.action === "chat") &&
        ruled === "allow" &&
        PermissionPolicy.evaluateAll(yield* savedPolicy(), input.action, input.resources, options) !== "allow"
          ? "ask"
          : ruled
      const event = yield* hooks.trigger("permission", "evaluate", {
        sessionID: input.sessionID,
        agent: input.agent,
        action: input.action,
        resources: input.resources,
        metadata: input.metadata,
        source: row(input.source),
        effect,
      })
      const unattended = yield* Unattended
      // A person's yes to a script that names this very tool was the asking: its runs have nobody to ask again.
      const named =
        unattended?.some((rule) => rule.action === input.action && rule.effect === "allow") === true &&
        PermissionPolicy.evaluateAll(PermissionPolicy.fromRules(unattended), input.action, input.resources, options) ===
          "allow"
      if (event.effect !== "deny" && (policy?.effect === "ask" || (input.required !== undefined && !named))) {
        if (unattended === undefined)
          return {
            effect: "ask" as const,
            message: event.message ?? input.required,
            policy: effective,
            required: true,
          }
        return {
          effect: "deny" as const,
          message: `Permission ${input.action} needs approval, and nobody is present to give it`,
          policy: effective,
        }
      }
      const save = saveDenied ? undefined : input.save
      // With nobody there, what a file or the chat allows is no yes for a ring either: only the saved one is, and
      // that one already stands as "allow" above.
      if (input.action === "call" && event.effect === "ask" && unattended !== undefined)
        return { effect: "deny" as const, message: "Nobody said yes to this ring", policy: effective }
      if (event.effect !== "ask" || unattended === undefined)
        return { effect: event.effect, message: event.message, policy: effective, save }
      // When an evaluate hook downgraded `allow` to `ask`, unattended rules must explicitly allow the request
      // rather than inheriting the pre-hook `allow` from `effective`.
      const settled =
        effect === "ask" ? PermissionPolicy.override(effective, unattended) : PermissionPolicy.fromRules(unattended)
      if (
        (effect === "ask" || input.resources.length > 0) &&
        PermissionPolicy.evaluateAll(settled, input.action, input.resources, options) === "allow"
      )
        return { effect: "allow" as const, policy: effective }
      return {
        effect: "deny" as const,
        message: `Permission ${input.action} needs approval, and nobody is present to give it`,
        policy: effective,
      }
    })

    const blocked = (
      input: AssertInput,
      result: { readonly policy: PermissionPolicy.Policy; readonly message?: string },
    ) =>
      new BlockedError({
        rules: PermissionPolicy.relevant(result.policy, input.action),
        permission: input.action,
        resources: input.resources,
        reason: result.message,
      })

    function request(input: AssertInput, result: Evaluated): Request {
      const base = input.metadata && withoutUndefined(input.metadata)
      const metadata = result.required
        ? { ...base, required: true, ...(result.question ? { guard: result.question } : {}) }
        : base
      return {
        id: input.id ?? ID.create(),
        sessionID: input.sessionID,
        action: input.action,
        resources: input.resources,
        save: result.save,
        metadata,
        source: row(input.source),
        // A client that does not know the question still says what it is about.
        message: result.message ?? asked(result.question),
      }
    }

    const create = (request: Request, input: AssertInput, question?: Guard.Question) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const deferred = yield* Deferred.make<void, DeclinedError | CorrectedError>()
          const item: Pending = {
            request,
            agent: input.agent,
            facts: input.facts,
            required: input.required,
            question,
            deferred,
          }
          if (closed) {
            yield* Deferred.fail(deferred, new DeclinedError({ ended: true }))
            return item
          }
          if (pending.has(request.id)) return yield* new AlreadyExistsError({ requestID: request.id })
          pending.set(request.id, item)
          yield* bus
            .publish(Permission.Event.Asked, request)
            .pipe(Effect.onError(() => Effect.sync(() => pending.delete(request.id))))
          return item
        }),
      )

    const ask = Effect.fn("Permission.ask")(function* (input: AssertInput) {
      if (closed) return { id: input.id ?? ID.create(), effect: "deny" as const }
      const result = yield* evaluateInput(input)
      const value = request(input, result)
      if (result.effect === "ask") yield* create(value, input, result.question)
      return { id: value.id, effect: result.effect }
    })

    /**
     * A question can wait for hours while the chat works on, and the script it is about may be another one by then. So
     * the guard looks again after a yes: what was not on the card is asked for with a card of its own.
     */
    const settle = <E>(input: AssertInput, evaluated: Effect.Effect<Evaluated, E>) =>
      Effect.gen(function* () {
        let seen = yield* settleOnce(input, evaluated)
        while (seen) {
          const { question, read } = seen
          const shown = new Set(question?.findings.map(thing))
          const again = yield* evaluateGuard(input, settled)
          if (again.effect === "allow") return
          const same = again.read?.entries().every(([path, text]) => read?.has(path) && read.get(path) === text)
          if (same && again.question?.findings.every((item) => shown.has(thing(item)))) return
          seen = yield* settleOnce(input, Effect.succeed(again))
        }
      })

    const thing = (item: Guard.Finding) => [item.key, item.say, item.level].join("|")

    /** What a person said yes to, if the guard had asked. */
    const settleOnce = <E>(input: AssertInput, evaluated: Effect.Effect<Evaluated, E>) =>
      Effect.gen(function* () {
        if (closed) return yield* Effect.die(new DeclinedError({ ended: true }))
        const result = yield* evaluated
        return yield* Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            if (result.effect === "deny") return yield* blocked(input, result)
            if (result.effect === "allow") return
            const item = yield* create(request(input, result), input, result.question).pipe(
              // Internal callers never supply a request ID, so a duplicate is a defect here, not caller input.
              Effect.catchTag("Permission.AlreadyExistsError", (error) => Effect.die(error)),
            )
            yield* restore(Deferred.await(item.deferred)).pipe(
              // A no, a stop or a turn that ended: the job does not start.
              Effect.onError(() => Effect.sync(() => giveBack(result.question?.findings))),
              // Deliberate defect tunnel: leaves wrap execution in blanket `mapError`, which
              // must not convert a user's decline into model-facing tool output. The decline
              // resurfaces as a typed failure at SessionModelRequest.executeTool. A decline
              // WITH feedback (CorrectedError) intentionally stays typed so the leaf can turn
              // it into ToolFailure and the model continues.
              Effect.catchTag("Permission.DeclinedError", (error) => Effect.die(error)),
              Effect.ensuring(
                Effect.sync(() => {
                  pending.delete(item.request.id)
                }),
              ),
            )
            return result.question && result
          }),
        )
      })

    const assert = Effect.fn("Permission.assert")((input: AssertInput) => settle(input, evaluateInput(input)))

    const hold = Effect.fn("Permission.hold")((input: AssertInput) => settle(input, evaluateGuard(input, settled)))

    const free = Effect.fn("Permission.free")(function* (input: AssertInput) {
      return (yield* evaluateGuard(input, settled)).effect === "allow"
    })

    const assertNotDenied = Effect.fn("Permission.assertNotDenied")(function* (input: AssertInput) {
      const result = yield* evaluateInput(input)
      if (result.effect !== "deny") return
      return yield* blocked(input, result)
    })

    const allows = Effect.fn("Permission.allows")(function* (input: AssertInput) {
      if (closed) return false
      return (yield* evaluateInput(input)).effect === "allow"
    })

    const reply = Effect.fn("Permission.reply")((input: ReplyInput) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const existing = pending.get(input.requestID)
          if (!existing) return yield* new NotFoundError({ requestID: input.requestID })
          const { question } = existing
          const changes = question?.findings.some((item) => item.kind === "server" && item.level === "change") === true
          // A job that may spend, or whose card had no whole price, takes no yes beyond itself: an "always" sent for
          // it is a yes once, to the engine, to the saved rules and in the record.
          const once = question?.findings.some((item) => item.kind === "big" && !GuardSchema.holds(item.big)) === true
          const said = once && input.reply === "always" ? "once" : input.reply
          // "Look only" to a command that is more than a look: the yes holds for looking, this command stays a no.
          const looking = said !== "reject" && changes && input.answer?.level === "look"
          // An older app or phone knows no scope: its "always" means this chat.
          const scope = said === "always" ? (input.answer?.scope ?? "chat") : undefined
          if (question && said !== "reject")
            yield* guard.allow({
              chat: { root: yield* guard.root(existing.request.sessionID), folder: location.directory },
              question,
              answer: { scope, level: input.answer?.level },
              agent: existing.agent,
            })
          // The record in Settings, "What May It Do": what was asked and what the person said, also when it was no.
          if (question)
            yield* guard.record({
              chat: { root: yield* guard.root(existing.request.sessionID), folder: location.directory },
              question,
              reply: said === "reject" ? "reject" : said === "always" ? "always" : "once",
              answer: { scope, level: input.answer?.level },
              agent: existing.agent,
            })
          // Told once in this chat whose model reads their own mail, keys or a server's content: a yes answers it.
          if (question?.private && said !== "reject")
            yield* guard.tell(yield* guard.root(existing.request.sessionID), question.private.provider)
          if (said === "reject" || looking) giveBack(question?.findings)
          if (looking) {
            yield* bus.publish(Permission.Event.Replied, {
              sessionID: existing.request.sessionID,
              requestID: existing.request.id,
              reply: "reject",
            })
            yield* Deferred.fail(existing.deferred, new CorrectedError({ feedback: LOOK_ONLY }))
            pending.delete(input.requestID)
            return
          }
          yield* bus.publish(Permission.Event.Replied, {
            sessionID: existing.request.sessionID,
            requestID: existing.request.id,
            reply: said,
          })

          if (said === "reject") {
            yield* Deferred.fail(
              existing.deferred,
              input.message ? new CorrectedError({ feedback: input.message }) : new DeclinedError(),
            )
            pending.delete(input.requestID)
            for (const [id, item] of pending) {
              if (item.request.sessionID !== existing.request.sessionID) continue
              if (item.request.source?.messageID !== existing.request.source?.messageID) continue
              yield* bus.publish(Permission.Event.Replied, {
                sessionID: item.request.sessionID,
                requestID: item.request.id,
                reply: "reject",
              })
              // Feedback applies to the whole batch, so parallel asks don't end the step.
              yield* Deferred.fail(
                item.deferred,
                input.message ? new CorrectedError({ feedback: input.message }) : new DeclinedError(),
              )
              giveBack(item.question?.findings)
              pending.delete(id)
            }
            return
          }

          if (said === "always" && existing.request.save?.length) {
            yield* saved.add({
              projectID: location.project.id,
              action: existing.request.action,
              resources: existing.request.save,
            })
          }
          yield* Deferred.succeed(existing.deferred, undefined)
          pending.delete(input.requestID)
          if (said !== "always" || (!existing.request.save?.length && !question)) return

          for (const [id, item] of pending) {
            if (item.request.metadata?.required === true && !item.question) continue
            const result = yield* evaluateInput({
              ...item.request,
              agent: item.agent,
              facts: item.facts,
              required: item.required,
            }).pipe(Effect.catchTag("Session.NotFoundError", () => Effect.undefined))
            if (result?.effect !== "allow") continue
            yield* bus.publish(Permission.Event.Replied, {
              sessionID: item.request.sessionID,
              requestID: item.request.id,
              reply: "always",
            })
            yield* Deferred.succeed(item.deferred, undefined)
            pending.delete(id)
          }
        }),
      ),
    )

    const list = Effect.fn("Permission.list")(function* () {
      return Array.from(pending.values(), (item) => item.request)
    })

    const get = Effect.fn("Permission.get")(function* (id: ID) {
      return pending.get(id)?.request
    })

    const forSession = Effect.fn("Permission.forSession")(function* (sessionID: SessionSchema.ID) {
      return Array.from(pending.values(), (item) => item.request).filter((request) => request.sessionID === sessionID)
    })

    // Standalone asks have no awaiting fiber, so a Session delete must reject them at the owner.
    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) =>
        InteractionSettlement.settle({ sessionID: event.data.sessionID, permission: { forSession, reply } }),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    return Service.of({ ask, assert, hold, free, assertNotDenied, allows, reply, get, forSession, list, nested, close })
  }),
)

const LOOK_ONLY =
  "The person allowed only looking on that computer. Use one plain reading command at a time, such as ls, cat, tail, grep or systemctl status: no pipes, no redirects, no sudo, nothing chained. If you need more, say what for."

/** What a client without the question card is told, when the card would say it in its own words. */
function asked(question?: Guard.Question) {
  if (!question) return undefined
  const first = question.findings[0]

  if (first) return `The agent wants to ${first.title}.`
  const what = question.private?.what

  return what === "mail"
    ? "The agent wants to bring your mail into this chat, where your model would read it."
    : what === "keys"
      ? "The agent wants to bring a key file into this chat, where your model would read it."
      : "The agent wants to bring a server's content into this chat, where your model would read it."
}

interface Evaluated {
  readonly effect: Permission.Effect
  readonly message?: string
  readonly policy: PermissionPolicy.Policy
  readonly required?: boolean
  readonly save?: readonly string[]
  readonly question?: Guard.Question
  /** The files the guard read for its question, each with a hash of what was in it. */
  readonly read?: ReadonlyMap<string, string | undefined>
}

// Tools copy optional inputs straight into metadata, nested objects included; undefined values are not JSON
// and would fail the HttpApi response encoder when clients list pending requests.
function withoutUndefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, isRecord(value) ? withoutUndefined(value) : value]),
  )
}

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    Bus.node,
    Config.node,
    Environment.node,
    Location.node,
    Machines.node,
    Agent.node,
    SessionStore.node,
    PermissionSaved.node,
    PluginHooks.node,
    Guard.node,
  ],
})
