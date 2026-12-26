export * as Guard from "./guard.js"

import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { Guard } from "@openrho/schema/guard"
import { Bus } from "./bus.js"
import { GuardBig } from "./guard/big.js"
import { GuardPurse } from "./guard/purse.js"
import { GuardFolder } from "./guard/folder.js"
import type { GuardJudge } from "./guard/judge.js"
import { GuardMemory } from "./guard/memory.js"
import { SessionEvent } from "./session/event.js"
import { SessionLetter } from "./session/letter.js"
import type { SessionSchema } from "./session/schema.js"
import { SessionStore } from "./session/store.js"

export const Choice = Guard.Choice
export type Choice = Guard.Choice
export type Facts = GuardJudge.Facts
export type Finding = Guard.Finding
export type Question = Guard.Question
export type Answer = Guard.Answer
export type Grant = Guard.Grant
export type Answered = Guard.Answered
export type State = Guard.State

/** What a new person gets, and what holds again once "go" has ended. */
const RECOMMENDED: Choice = { mode: "big" }
const EVERYTHING = GuardFolder.EVERYTHING
const chatKey = (id: string) => `guard:choice:chat:${id}`
const BEFORE = ":before"
const GRANT = "guard:grant:"
const LIVE = "guard:live:"
/** What a person agreed a big job would use: for this chat, and for the one job only. */
const BIG = "guard:big:"
const ONE = ":job"
/** A big job the chat was already told about under "Just go". */
const TOLD = "guard:big:told:"
/** What a script's yes has already paid for in its run, so the run's calls are added up, not measured one by one. */
const SPEND = ":spent:"
/** An answered question, under the chat it was asked in: a deleted chat takes its own along. */
const ANSWERED = "guard:answered:"
/** A chat and a model maker where the person was told whose model reads their mail, keys or a server's content. */
const PRIVATE = "guard:private:"
/** How many answered questions are kept: the last two hundred, and no more. */
const KEEP_ANSWERED = 200

const decodeChoice = Schema.decodeUnknownOption(Guard.Choice)
const decodeGrant = Schema.decodeUnknownOption(Guard.Grant)
const decodeAnswered = Schema.decodeUnknownOption(Guard.Answered)

/** What was said yes to, so the same work is not asked again and one that grew past twice it is. */
const Said = Schema.Struct({
  helpers: Schema.Union([Schema.Finite, Schema.Literal("unknown")]).pipe(Schema.optional),
  pieces: Schema.Union([Schema.Finite, Schema.Literal("unknown")]).pipe(Schema.optional),
  /** The kinds of paid piece, as one word: "picture" or "picture+video". */
  makes: Schema.String.pipe(Schema.optional),
  /** How many of each kind, when the job made more than one. */
  parts: Schema.Array(
    Schema.Struct({
      makes: Schema.String,
      size: Schema.Union([Schema.Finite, Schema.Literal("unknown")]),
    }),
  ).pipe(Schema.optional),
  /** The helpers' model, where the job named one. */
  model: Schema.String.pipe(Schema.optional),
  /** Where the money came from: the plan, credit or a key. */
  purse: Schema.String.pipe(Schema.optional),
  /** What the whole job cost, where every part of it had a price. */
  price: Schema.Finite.pipe(Schema.optional),
  /** The yes was to a Code Mode script, so it covers the paid calls that script makes. */
  script: Schema.Boolean.pipe(Schema.optional),
  /** When it was said: a yes from before another chat's words came is not about those. */
  at: Schema.Finite.pipe(Schema.optional),
  /** The job this answer was for, when the answer was for that one job only. */
  job: Schema.String.pipe(Schema.optional),
})
const decodeSaid = Schema.decodeUnknownOption(Said)

/**
 * What one run of a script has paid for: for each kind of piece how many calls (each makes one piece) and the last one
 * counted, and for the run as a whole the dollars, in `n`.
 */
const Spent = Schema.Struct({ n: Schema.Finite, last: Schema.String })
const decodeSpent = Schema.decodeUnknownOption(Spent)
const spentAt = (value: Schema.Json | undefined) => Option.getOrUndefined(decodeSpent(value))

/** The dollars a run's own card said; none where it said a loop decides how many. */
const Card = Schema.Struct({ usd: Schema.Finite.pipe(Schema.optional) })
const decodeCard = Schema.decodeUnknownOption(Card)

/** A card's price is rounded to cents, so the calls that add up to it may differ by less than one. */
const CENT = 0.005

/** What a script's card says the run may spend: its price, unless some kind of piece has no count. */
const cardOf = (big: Guard.Big): Schema.Json =>
  big.price === undefined ||
  [big, ...(big.also ?? [])].some((one) => one.makes !== undefined && one.pieces === undefined)
    ? {}
    : { usd: big.price }

/**
 * The person who starts the engine may say how it works, for a machine nobody sits at: OPENRHO_GUARD=ask|big|go. It is
 * read once, as the engine starts, so nothing an agent runs later changes it.
 */
const started = (() => {
  const mode = process.env.OPENRHO_GUARD
  if (mode === "ask" || mode === "big") return { mode } satisfies Choice
  return mode === "go" ? ({ mode, allow: ["money", "live", "wipe", "send"] } satisfies Choice) : undefined
})()

export interface Chat {
  readonly root: SessionSchema.ID
  readonly folder: string
}

export interface Interface {
  /** Only the rules decide: for our own suites, which check those. */
  readonly off: boolean
  /** What holds for a chat, or for every chat without a choice of its own. */
  readonly state: (sessionID?: SessionSchema.ID) => Effect.Effect<State>
  /** A person's choice, for one chat or for everything; without one the chat follows everything again. */
  readonly choose: (input: { readonly sessionID?: SessionSchema.ID; readonly choice?: Choice }) => Effect.Effect<State>
  /** The chat a helper works for: a yes and a choice given there hold for its helpers too. */
  readonly root: (sessionID: SessionSchema.ID) => Effect.Effect<SessionSchema.ID>
  /** Of what a request would do, that which nobody has allowed yet. */
  readonly open: (chat: Chat, state: State, findings: readonly Finding[]) => Effect.Effect<readonly Finding[]>
  /** The one quiet line a chat gets when a big job among these starts without a question. */
  readonly announce: (chat: Chat, findings: readonly Finding[]) => Effect.Effect<void>
  readonly allow: (input: {
    readonly chat: Chat
    readonly question: Question
    readonly answer: Answer
    readonly agent?: string
  }) => Effect.Effect<void>
  /** Keeps what was asked and what the person said, for the record in Settings. */
  readonly record: (input: {
    readonly chat: Chat
    readonly question: Question
    readonly reply: Guard.Answered["reply"]
    readonly answer?: Answer
    readonly agent?: string
  }) => Effect.Effect<void>
  /** The last two hundred questions and their answers, newest first. */
  readonly history: () => Effect.Effect<readonly Answered[]>
  /** Whether a person said yes to showing a key in this chat. */
  readonly shown: (root: SessionSchema.ID) => Effect.Effect<boolean>
  /** Whether a person was told, in this chat, whose model reads their mail, key files or a server's content. */
  readonly told: (root: SessionSchema.ID, provider: string) => boolean
  /** That they were told, and said yes: the question comes once in a chat for that model maker. */
  readonly tell: (root: SessionSchema.ID, provider: string) => Effect.Effect<void>
  readonly grants: () => Effect.Effect<readonly Grant[]>
  /** Takes one yes back, or all of them. */
  readonly revoke: (id?: string) => Effect.Effect<void>
  /** Lets a connector work unasked, or takes every standing yes about it back. */
  readonly connector: (server: string, allowed: boolean) => Effect.Effect<void>
  /** Marks another computer as one people use right now. */
  readonly live: (host: string, live: boolean) => Effect.Effect<void>
  readonly servers: () => Effect.Effect<readonly string[]>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Guard") {}

const make = (started?: Choice, off = false) =>
  Effect.gen(function* () {
    const memory = yield* GuardMemory.Service
    const bus = yield* Bus.Service
    const sessions = yield* SessionStore.Service
    const keys = new Map<SessionSchema.ID, number>()

    const root = Effect.fn("Guard.root")(function* (sessionID: SessionSchema.ID) {
      let id = sessionID
      // A chain of helpers is short; the limit only ends a broken one.
      for (let step = 0; step < 32; step++) {
        const parent = (yield* sessions.get(id))?.parentID
        if (!parent) return id
        id = parent
      }
      return id
    })

    const stored = Effect.fnUntraced(function* (key: string) {
      const choice = Option.getOrUndefined(decodeChoice(memory.get(key)))
      if (!choice) return undefined
      const ended = choice.until !== undefined && choice.until <= (yield* Clock.currentTimeMillis)
      // An hour of "Just go" is over: what was chosen before it holds again.
      return ended ? Option.getOrUndefined(decodeChoice(memory.get(key + BEFORE))) : choice
    })

    const state = Effect.fn("Guard.state")(function* (sessionID?: SessionSchema.ID) {
      const chat = sessionID === undefined ? undefined : yield* stored(chatKey(yield* root(sessionID)))
      const everything = yield* stored(EVERYTHING)
      const chosen = everything !== undefined || started !== undefined
      const from = chat ? ("chat" as const) : ("everything" as const)
      const now = chat ?? everything ?? started ?? RECOMMENDED
      // Another chat's words set nothing going more freely than that chat itself may work.
      const metadata = sessionID === undefined ? undefined : (yield* sessions.get(yield* root(sessionID)))?.metadata
      return {
        now: SessionLetter.limited({ now, from }, metadata),
        from,
        chosen,
      }
    })

    /** Since when a chat follows another one's words; before all time when it does not. */
    const follows = Effect.fnUntraced(function* (id: SessionSchema.ID) {
      const from = SessionLetter.following((yield* sessions.get(id))?.metadata)
      // Begun before we wrote down when: no earlier yes is known to be about it.
      return from ? (from.since ?? Number.MAX_SAFE_INTEGER) : -1
    })

    const updated = (sessionID?: SessionSchema.ID) =>
      bus.publish(Guard.Event.Updated, sessionID === undefined ? {} : { sessionID }).pipe(Effect.asVoid)

    /** Ends the standing yes a big job wrote, for one chat or for every chat, so the next job is asked again. */
    const forget = Effect.fnUntraced(function* (sessionID?: SessionSchema.ID) {
      const chat = sessionID === undefined ? undefined : yield* root(sessionID)
      const prefix = chat === undefined ? BIG : BIG + chat
      // One standing yes per grant, so ending one leaves the others standing. A yes for one job is not standing.
      const keys = memory.list(prefix).flatMap((entry) => {
        // What a run has spent is no yes: forgetting it would give a running script its budget again.
        if (entry.key.startsWith(TOLD) || entry.key.endsWith(ONE) || entry.key.includes(SPEND)) return []
        if (chat === undefined) return [entry.key]
        return entry.key === prefix || entry.key.startsWith(prefix + ":") ? [entry.key] : []
      })
      yield* Effect.forEach(keys, (key) => memory.remove(key), { discard: true })
      // A big job's standing yes is kept beside its grant; Settings must not list one that no longer holds.
      const grants = memory.list(GRANT).flatMap((entry) => {
        const grant = Option.getOrUndefined(decodeGrant(entry.value))
        if (grant?.kind !== "big") return []
        if (chat !== undefined && grant.sessionID !== chat) return []
        return [entry.key]
      })
      yield* Effect.forEach(grants, (key) => memory.remove(key), { discard: true })
    })

    const choose = Effect.fn("Guard.choose")(function* (input: {
      readonly sessionID?: SessionSchema.ID
      readonly choice?: Choice
    }) {
      const key = input.sessionID === undefined ? EVERYTHING : chatKey(yield* root(input.sessionID))
      const before = yield* stored(key)
      if (input.choice?.until === undefined) yield* memory.remove(key + BEFORE)
      else if (before?.until === undefined) {
        const again = before ?? (input.sessionID === undefined ? RECOMMENDED : undefined)
        if (again) yield* memory.hold(key + BEFORE, encode(Guard.Choice, again))
      }
      if (input.choice?.until !== undefined) yield* memory.hold(key, encode(Guard.Choice, input.choice))
      else if (input.choice) yield* memory.set(key, encode(Guard.Choice, input.choice))
      else yield* memory.remove(key)
      // A chat put back on "Ask me first" asks again, whatever a big job's standing yes said before.
      yield* forget(input.sessionID)
      yield* updated(input.sessionID)
      return yield* state(input.sessionID)
    })

    const grants = Effect.fn("Guard.grants")(() =>
      Effect.sync(() =>
        memory
          .list(GRANT)
          .flatMap((entry) => Option.toArray(decodeGrant(entry.value)))
          // Money is allowed once and never longer: a yes for it that was saved before this rule counts for nothing.
          .filter((grant) => grant.kind !== "money"),
      ),
    )

    const servers = Effect.fn("Guard.servers")(() =>
      Effect.sync(() => memory.list(LIVE).map((entry) => entry.key.slice(LIVE.length))),
    )

    const announce = Effect.fn("Guard.announce")(function* (chat: Chat, findings: readonly Finding[]) {
      // A job that may spend is asked, so no line says it started without a question.
      const item = findings.find((one) => one.kind === "big" && !Guard.spends(one.big))
      if (item?.big === undefined) return
      GuardPurse.forget()
      const key = TOLD + chat.root + ":" + item.key
      if (memory.get(key) !== undefined) return
      // Held only while the engine runs: a job's key does not come back after a restart, so neither should its mark.
      yield* memory.hold(key, true)
      // The price the card would have shown, so the quiet line does not say "not known" about a price that is.
      const price = priceOf(item)
      yield* bus.publish(SessionEvent.Synthetic, {
        sessionID: chat.root,
        text: `${GuardBig.says({ job: jobOf(item), ...(price === undefined ? {} : { price }) })}.`,
        description: item.title,
        metadata: { source: "guard", notice: "big" },
      })
    })

    /** Whether the person already said yes to this big job, for this chat or for this one job. */
    const hears = Effect.fnUntraced(function* (chat: Chat, item: Finding) {
      const job = jobOf(item)
      const run = item.big?.run
      /** How many pieces of one kind a yes said the job would make; undefined where it did not say. */
      const promised = (said: typeof Said.Type) => {
        const makes = job.paid?.makes
        if (makes === undefined) return undefined
        if (said.parts !== undefined) return said.parts.find((one) => one.makes === makes)?.size
        return said.makes === makes ? said.pieces : undefined
      }
      /**
       * Whether this call keeps a script's run within the dollars its card said and within twice its pieces; past
       * either, the call is a new question.
       */
      const within = (said: typeof Said.Type) => {
        // A yes to this very call is about it alone, whatever the run has spent.
        if (run === undefined || said.job === item.key) return true
        const card = Option.getOrUndefined(decodeCard(memory.get(BIG + chat.root + SPEND + run + ":card")))
        // A run that showed no card of its own is held to what the card behind this yes said.
        const limit = card === undefined ? said.price : card.usd
        const usd = spentAt(memory.get(BIG + chat.root + SPEND + run + ":usd"))?.n ?? 0
        if (limit !== undefined && usd + (item.big?.price ?? 0) > limit + CENT) return false
        const size = promised(said)
        if (size === undefined || size === "unknown") return true
        const key = BIG + chat.root + SPEND + run + ":" + (job.paid?.makes ?? "")
        return (spentAt(memory.get(key))?.n ?? 0) + 1 <= size * 2
      }
      const since = yield* follows(chat.root)
      const covers = (said: typeof Said.Type | undefined) =>
        said !== undefined &&
        (said.at ?? 0) > since &&
        // A yes to a script covers the paid calls that one run makes, though each call has a key of its own. It is no
        // yes to the next script, nor to a call the agent makes outside of it.
        // A yes for the chat never stands in for a question about dollars, or for a card without a whole price.
        (said.job === undefined
          ? Guard.holds(item.big)
          : said.job === item.key || (run !== undefined && said.job === `big:${run}`)) &&
        !GuardBig.again(said, job, priceOf(item)) &&
        within(said)
      const prefix = BIG + chat.root
      const said = memory
        .list(prefix)
        // A run's spend counter is kept beside the yes, and is not one.
        .filter(
          (entry) =>
            (entry.key === prefix || entry.key.startsWith(prefix + ":")) && !entry.key.startsWith(prefix + SPEND),
        )
        .flatMap((entry) => Option.toArray(decodeSaid(entry.value)))
      const matches = said.filter((one) => covers(one))
      return {
        key: item.key,
        said: matches.length > 0,
        script: run !== undefined && matches.some((one) => one.script === true),
        // A paid call the yes covered is added to what the run has spent, so the next one is measured against the card.
        ...(matches.length > 0 && run !== undefined && item.big?.makes !== undefined
          ? { spend: { run, makes: item.big.makes, usd: item.big.price ?? 0 } }
          : {}),
      }
    })

    /** Writes down what a script's own card said, before its run makes a paid call. */
    const carded = Effect.fnUntraced(function* (chat: SessionSchema.ID, item: Finding) {
      if (item.big?.script !== true || item.big.run !== undefined) return
      yield* memory.set(BIG + chat + SPEND + item.key.slice("big:".length) + ":card", cardOf(item.big))
    })

    const open = Effect.fn("Guard.open")(function* (chat: Chat, current: State, findings: readonly Finding[]) {
      if (findings.length === 0) return []
      const live = findings.some((item) => item.kind === "server") ? yield* servers() : []
      const marked = findings.map((item) =>
        item.kind === "server" && live.includes((item.target ?? "").toLowerCase())
          ? { ...item, live: true, always: item.level === "change" ? [] : item.always }
          : item.kind === "big" && !Guard.holds(item.big)
            ? { ...item, always: [] }
            : item,
      )
      // Under "Just go" the guard asks nothing for a big job: the chat gets one quiet line instead.
      if (current.now.mode === "go") yield* announce(chat, marked)
      const said = yield* Effect.forEach(
        marked.filter((item) => item.kind === "big"),
        (item) => hears(chat, item),
      )
      // What a script's yes has paid for so far in this run: the next call is measured against the card, not alone.
      for (const one of said) {
        if (one.spend === undefined) continue
        const key = BIG + chat.root + SPEND + one.spend.run + ":" + one.spend.makes
        const before = spentAt(memory.get(key))
        if (before?.last === one.key) continue
        // Written down, not held: a durable run can come back after a restart, and its yes does too.
        yield* memory.set(key, { n: (before?.n ?? 0) + 1, last: one.key })
        const total = BIG + chat.root + SPEND + one.spend.run + ":usd"
        yield* memory.set(total, { n: (spentAt(memory.get(total))?.n ?? 0) + one.spend.usd, last: one.key })
      }
      const agreed = new Set(said.filter((item) => item.said).map((item) => item.key))
      for (const key of agreed) GuardPurse.started(key)
      // A script let through on an earlier yes has a card too, though nobody was shown it: its run is held to it.
      for (const item of marked) if (agreed.has(item.key)) yield* carded(chat.root, item)
      // A job that starts on an earlier yes spends too: the next one is measured against a fresh read. A script's own
      // paid calls carry its run and are left alone, or each would wait on the account.
      if (marked.some((item) => agreed.has(item.key) && item.kind === "big" && item.big?.run === undefined))
        GuardPurse.forget()
      const scripted = new Set(said.filter((item) => item.said && item.script).map((item) => item.key))
      const asked = marked.filter((item) => {
        if (!asks(current, item) || agreed.has(item.key)) return false
        // A write beside a paid call the script's own card showed is that call, not a second question.
        if (
          (item.say === "connector.write" || item.say === "connector.unmarked") &&
          marked.some((one) => one.kind === "big" && scripted.has(one.key))
        )
          return false
        return true
      })
      if (asked.length === 0) return []
      // What a person allowed in this chat before another chat's words came was not about those.
      const since = yield* follows(chat.root)
      const given = (yield* grants()).filter((one) => one.scope !== "chat" || one.created > since)
      const now = yield* Clock.currentTimeMillis
      const left: Finding[] = []
      for (const item of asked) {
        const grant = given.find((one) => covers(one, item, chat))
        if (!grant) {
          left.push(item)
          continue
        }
        if (item.say === "secret.read") keys.set(chat.root, now)
        // Minutes are enough for "last used", and a loop does not write the same line each second.
        if (now - (grant.used ?? 0) > 60_000)
          yield* memory.set(GRANT + grant.id, encode(Guard.Grant, { ...grant, used: now }))
      }
      return left
    })

    const allow = Effect.fn("Guard.allow")(function* (input: {
      readonly chat: Chat
      readonly question: Question
      readonly answer: Answer
      readonly agent?: string
    }) {
      const { level } = input.answer
      const now = yield* Clock.currentTimeMillis
      if (input.question.findings.some((item) => item.say === "secret.read")) keys.set(input.chat.root, now)
      // A big job remembers what was said yes to, and when, so the same work is not asked again.
      const big = input.question.findings.find((item) => item.kind === "big")
      const agreed = big === undefined ? undefined : GuardBig.agreed(jobOf(big), priceOf(big))
      // Where a job may spend dollars, or its card had no whole price, a yes is for this job only, whatever was sent.
      const scope = big !== undefined && !Guard.holds(big.big) ? undefined : input.answer.scope
      // What the account said before this job is not what is left after it.
      if (big !== undefined) {
        GuardPurse.started(big.key)
        GuardPurse.forget()
      }
      // A yes for one job is kept apart from the chat's, which is kept beside the grant it makes.
      if (big !== undefined && agreed !== undefined && scope !== "chat")
        yield* memory.set(BIG + input.chat.root + ONE, encode(Said, { ...agreed, job: big.key, at: now }))
      if (big !== undefined) yield* carded(input.chat.root, big)
      if (scope === undefined) return
      // A big job's card is the whole question. Its yes covers this request once; it must not make a standing yes to
      // every other finding the card did not draw, such as the connector write that makes a paid video.
      const shown = big === undefined ? input.question.findings : [big]
      for (const item of shown) {
        // Money is asked each time: "in this chat" keeps nothing for it, whatever a client asked for.
        if (item.kind === "money") continue
        // What is never allowed for good holds in this chat at most, whatever a client asked for.
        const may = item.kind === "server" && level === "look" ? ["server"] : item.always
        const at = scope === "chat" || may.includes(scope) ? scope : "chat"
        const whole =
          item.kind === "connector" && (at === "connector" || at === "chat") && !/\.(?:send|delete)$/.test(item.say)
        const grant: Grant = {
          id: `grt_${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`,
          key: whole ? `connector:${item.target}` : item.key,
          kind: item.kind,
          allows: whole ? `${item.target}` : item.allows,
          scope: at,
          created: now,
          ...(item.kind === "server" ? { level: level ?? item.level ?? "look" } : {}),
          ...(at === "chat" ? { sessionID: input.chat.root } : {}),
          ...(at === "folder" ? { folder: input.chat.folder } : {}),
          ...(item.target === undefined ? {} : { target: item.target }),
          ...(input.agent === undefined ? {} : { agent: input.agent }),
        }
        yield* memory.set(GRANT + grant.id, encode(Guard.Grant, grant))
        if (item === big && agreed !== undefined && scope === "chat")
          yield* memory.set(BIG + input.chat.root + ":" + grant.id, encode(Said, { ...agreed, at: now }))
      }
      yield* updated()
    })

    const revoke = Effect.fn("Guard.revoke")(function* (id?: string) {
      if (id !== undefined) {
        const grant = Option.getOrUndefined(decodeGrant(memory.get(GRANT + id)))
        yield* memory.remove(GRANT + id)
        // A big job keeps its standing yes beside the grant; taking the grant back ends that one and no other.
        if (grant?.kind === "big" && grant.sessionID !== undefined)
          yield* memory.remove(BIG + grant.sessionID + ":" + grant.id)
      } else {
        yield* Effect.forEach(memory.list(GRANT), (entry) => memory.remove(entry.key), { discard: true })
        yield* Effect.forEach(
          memory.list(BIG),
          (entry) => (entry.key.startsWith(TOLD) ? Effect.void : memory.remove(entry.key)),
          { discard: true },
        )
      }
      yield* updated()
    })

    const kept = () =>
      memory
        .list(ANSWERED)
        .flatMap((entry) =>
          Option.toArray(decodeAnswered(entry.value)).map((answered) => ({ key: entry.key, answered })),
        )
        // Two answered in the same millisecond stand in the order they were kept, newest first.
        .toSorted(
          ({ answered: left }, { answered: right }) =>
            right.at - left.at || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0),
        )

    const history = Effect.fn("Guard.history")(() => Effect.sync(() => kept().map((entry) => entry.answered)))

    const record = Effect.fn("Guard.record")(function* (input: {
      readonly chat: Chat
      readonly question: Question
      readonly reply: Answered["reply"]
      readonly answer?: Answer
      readonly agent?: string
    }) {
      // A question still open when its chat is deleted is settled with a no: that leaves no line behind either.
      if (!(yield* sessions.get(input.chat.root))) return
      const now = yield* Clock.currentTimeMillis
      const { question } = input
      const answered: Answered = {
        id: `ans_${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`,
        asked: question.asked,
        at: now,
        reply: input.reply,
        ...(input.answer?.scope === undefined ? {} : { scope: input.answer.scope }),
        ...(input.answer?.level === undefined ? {} : { level: input.answer.level }),
        ...(input.agent === undefined ? {} : { agent: input.agent }),
        folder: question.folder,
        // What it was about, never how it was asked: a command can hold a key, and this list is kept.
        findings: question.findings.map((item) => {
          const target = keptTarget(item.say, item.target)

          return {
            kind: item.kind,
            say: item.say,
            title: keptTitle(
              item.title,
              COMMAND.test(item.target ?? "") || target === undefined ? item.target : undefined,
            ),
            ...(target === undefined ? {} : { target }),
            ...(item.level === undefined ? {} : { level: item.level }),
          }
        }),
      }
      yield* memory.set(`${ANSWERED}${input.chat.root}:${answered.id}`, encode(Guard.Answered, answered))
      for (const old of kept().slice(KEEP_ANSWERED)) yield* memory.remove(old.key)
    })

    const live = Effect.fn("Guard.live")(function* (host: string, on: boolean) {
      const key = LIVE + host.toLowerCase()
      yield* on ? memory.set(key, true) : memory.remove(key)
      yield* updated()
    })

    /** A person chose on the connector's own row whether it may work unasked. Sending and deleting stay a question. */
    const connector = Effect.fn("Guard.connector")(function* (server: string, allowed: boolean) {
      const of = (key: string) => key === `connector:${server}` || key.startsWith(`tool:${server}:`)
      yield* Effect.forEach(
        memory.list(GRANT).filter((entry) => Option.exists(decodeGrant(entry.value), (grant) => of(grant.key))),
        (entry) => memory.remove(entry.key),
        { discard: true },
      )
      if (allowed) {
        const now = yield* Clock.currentTimeMillis
        const grant: Grant = {
          id: `grt_${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`,
          key: `connector:${server}`,
          kind: "connector",
          allows: server,
          scope: "connector",
          created: now,
          target: server,
        }
        yield* memory.set(GRANT + grant.id, encode(Guard.Grant, grant))
      }
      yield* updated()
    })

    const shown = Effect.fn("Guard.shown")(function* (id: SessionSchema.ID) {
      const at = keys.get(id)
      return at !== undefined && at > (yield* follows(id))
    })

    const told = (id: SessionSchema.ID, provider: string) => memory.get(PRIVATE + id + ":" + provider) !== undefined

    const tell = Effect.fn("Guard.tell")(function* (id: SessionSchema.ID, provider: string) {
      yield* memory.set(PRIVATE + id + ":" + provider, true)
    })

    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) =>
        Effect.forEach(
          [ANSWERED, PRIVATE].flatMap((prefix) => memory.list(`${prefix}${event.data.sessionID}:`)),
          (entry) => memory.remove(entry.key),
          { discard: true },
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    return Service.of({
      off,
      shown,
      told,
      tell,
      state,
      choose,
      root,
      open,
      announce,
      allow,
      record,
      history,
      grants,
      revoke,
      connector,
      live,
      servers,
    })
  })

const encode = <A, E extends Schema.Json>(schema: Schema.Codec<A, E>, value: A): Schema.Json =>
  Schema.encodeSync(schema)(value)

/** Whether a choice asks for this at all. */
function asks(state: State, item: Finding) {
  const { mode, until, allow } = state.now
  // A big job that may spend dollars is asked every time, under "Just go" too.
  if (item.kind === "big" && Guard.spends(item.big)) return true
  if (mode === "ask") return true
  if (mode === "big") return item.kind !== "change"
  // For one chat or for an hour it means what it says. Without an end a few things stay a question.
  if (allow === undefined && (state.from === "chat" || until !== undefined)) return false
  const still = ((): Guard.Still | undefined => {
    if (item.kind === "money" || item.kind === "send" || item.kind === "wipe") return item.kind
    if (item.say === "delete.folder") return "wipe"
    if (item.say === "connector.send") return "send"
    return item.kind === "server" && item.live && item.level === "change" ? "live" : undefined
  })()
  return still !== undefined && !allow?.includes(still)
}

/** What a big finding says the job will use, to measure it against what a person agreed. */
function jobOf(item: Finding): GuardBig.Job {
  const big = item.big
  if (big === undefined) return {}
  return {
    ...(big.helpers === undefined && big.loop !== true
      ? {}
      : {
          helpers: {
            size: big.helpers ?? ("unknown" as const),
            ...(big.model === undefined
              ? {}
              : { model: { id: big.model, local: GuardBig.local(big.model.split("/")[0]) } }),
          },
        }),
    ...(big.purse === undefined
      ? {}
      : { purse: { kind: big.purse, ...(big.provider === undefined ? {} : { provider: big.provider }) } }),
    ...(big.script === true ? { script: true } : {}),
    ...(big.makes === undefined
      ? {}
      : {
          paid: { makes: big.makes, size: big.pieces ?? ("unknown" as const) },
          ...(big.also === undefined || big.also.length === 0
            ? {}
            : { also: big.also.map((one) => ({ makes: one.makes, size: one.pieces ?? ("unknown" as const) })) }),
        }),
  }
}

/** What a big finding says the job will cost; a job read back from its finding has the total, not each piece's price. */
const priceOf = (item: Finding) =>
  item.big?.price === undefined ? undefined : { usd: item.big.price, known: item.big.atLeast !== true }

/** The site of a web address, without its path, query or user. */
function site(address: string) {
  const authority = /^[a-z][\w+.-]*:\/\/([^/?#]+)/i.exec(address)?.[1] ?? address

  return authority.slice(authority.lastIndexOf("@") + 1)
}

/** The sayings whose target is a name: a file, a branch, a server or a tool. The rest carry a command's words. */
const NAMED =
  /^(?:secret|send|publish|delete|install|connector)\.|^(?:server|overwrite(?:\.here)?|wipe|money)$|^change\.(?:file|tool)$/

/** A word only a command line has: a flag, a pipe, a chain or a program run on the spot. A name has none. */
const COMMAND = /(?:^|\s)--?[A-Za-z]|`|\$\(|\$[\w:]+\s*[.([]|\|\||&&|[;<>]|\n/

/** The disk a command names, which is a name also where the rest of the target is a command's words. */
const DISK = /(?:^|\s)(\/dev\/[a-z][a-z0-9]{1,15})(?=\s|$)/

/** What of a finding the record may keep: a name, never the words the request was made in. */
function keptTarget(say: string, target: string | undefined) {
  if (target === undefined || target === "" || !NAMED.test(say)) return undefined
  // A program's label, or a wipe's own arguments, is a command and can hold a key.
  if (COMMAND.test(target)) return say === "wipe" ? DISK.exec(target)?.[1] : undefined

  return sited(target)
}

/** Every web address in a text as its site: one can stand inside a longer target or title. */
function sited(text: string) {
  return text.replace(/[a-z][\w+.-]*:\/\/[^\s]+/gi, (address) => site(address))
}

/** A title says what a thing is; where the target was not a name, the words it put in the title go too. */
function keptTitle(title: string, dropped: string | undefined) {
  if (dropped === undefined) return sited(title)
  const parts = [dropped, dropped.split(/[\\/]/).filter(Boolean).at(-1) ?? ""]

  return sited(parts.filter((part) => part.length >= 3).reduce((text, part) => text.replaceAll(part, ""), title)).trim()
}

/** Whether a standing yes reaches this chat: its own, its folder, or every chat. */
export function reaches(grant: Grant, chat: Chat) {
  if (grant.scope === "chat") return grant.sessionID === chat.root
  if (grant.scope === "folder") return grant.folder === chat.folder

  return true
}

function covers(grant: Grant, item: Finding, chat: Chat) {
  if (!reaches(grant, chat)) return false
  if (grant.key === `connector:${item.target}` && item.kind === "connector") return !/\.(?:send|delete)$/.test(item.say)
  if (grant.key !== item.key) return false
  if (item.kind !== "server" || item.level === "look") return true
  // Marked as live since then: a standing yes to change things no longer counts.
  return grant.level === "change" && (!item.live || grant.scope === "chat")
}

/** With what the person who starts the engine said; without it a new person's choice is still open. */
export const configured = (choice?: Choice, off = false) =>
  makeGlobalNode({
    service: Service,
    layer: Layer.effect(Service, make(choice, off)),
    deps: [GuardMemory.node, Bus.node, SessionStore.node],
  })

export const node = configured(started, process.env.OPENRHO_GUARD === "off")
