export * as Room from "./room.js"

import { Context, Effect, Layer, Schema, Semaphore, Stream } from "effect"
import { makeGlobalNode, type Node } from "@openrho/util/effect/app-node"
import type { LayerNode } from "@openrho/util/effect/layer-node"
import { Agent } from "@openrho/schema/agent"
import { Model } from "@openrho/schema/model"
import { Money } from "@openrho/schema/money"
import { Room } from "@openrho/schema/room"
import { AbsolutePath } from "@openrho/schema/schema"
import { Bus } from "./bus.js"
import { Guard } from "./guard.js"
import { Job } from "./job.js"
import { KV } from "./kv.js"
import { Location } from "./location.js"
import { LocationServiceMap } from "./location-service-map.js"
import { Permission } from "./permission.js"
import { Plugin } from "./plugin.js"
import { Session } from "./session.js"
import { SessionBackground } from "./session/background.js"
import { SessionEvent } from "./session/event.js"
import { SessionLetter } from "./session/letter.js"
import { TOOL_DECLINED } from "./session/runner/step.js"
import { SessionMessage } from "./session/message.js"
import { SessionSchema } from "./session/schema.js"

/**
 * A room: the person and several of their agents in one chat. The room keeps what was said; each agent works in a chat of
 * its own, is told what happened since it last heard, and its final words are posted here. An agent is called only when
 * it is named with @. Agents that keep calling each other are not cut off: after a while the room asks the person.
 */

export const Event = Room.Event

/** Answers in a row without the person, after which the room asks "Go on?" before anybody is called again. */
export const ASK_AFTER = 8

/** On a member's chat: the room it belongs to. */
export const memberKey = "openrho/room"
const Belongs = Schema.Struct({ roomID: Room.ID, memberID: Room.MemberID })
const decodeBelongs = Schema.decodeUnknownOption(Belongs)

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Room.NotFoundError", { roomID: Room.ID }) {
  override get message() {
    return `Room not found: ${this.roomID}`
  }
}

export class RefusedError extends Schema.TaggedError<RefusedError>()("Room.RefusedError", { message: Schema.String }) {}

const Came = Schema.Struct({ messageID: Schema.String, state: Room.Delivery })

const Kept = Schema.Struct({
  seq: Schema.Finite,
  from: Room.From,
  text: Schema.String,
  to: Schema.Array(Room.MemberID),
  came: Schema.optionalKey(Schema.Record(Schema.String, Came)),
  note: Schema.optionalKey(Schema.Literals(["joined", "left", "failed", "stopped", "asks"])),
  time: Schema.Finite,
})
type Kept = typeof Kept.Type

const Seat = Schema.Struct({
  id: Room.MemberID,
  name: Schema.String,
  agent: Agent.ID,
  model: Schema.optionalKey(Model.Ref),
  sessionID: SessionSchema.ID,
  /** The last line of the room it has been told. */
  heard: Schema.Finite,
  /** The calls it has not answered yet, by the id of the message put into its chat. */
  open: Schema.Array(Schema.String),
  /** The last of its answers that was posted. */
  answered: Schema.optionalKey(Schema.String),
})
type Seat = typeof Seat.Type

const Held = Schema.Struct({ member: Room.MemberID, by: Room.MemberID })

const State = Schema.Struct({
  id: Room.ID,
  name: Schema.String,
  directory: Schema.String,
  members: Schema.Array(Seat),
  state: Schema.Literals(["quiet", "working", "asks", "stopped"]),
  turns: Schema.Finite,
  held: Schema.Array(Held),
  messages: Schema.Array(Kept),
  seq: Schema.Finite,
  created: Schema.Finite,
  updated: Schema.Finite,
})
type State = typeof State.Type

const encode = Schema.encodeSync(State)
const decode = Schema.decodeUnknownEffect(State)

const PREFIX = "room:"
const NAME = /^[\p{L}\p{N}_-]{1,32}$/u
const MENTION = /(?<![\p{L}\p{N}_.@-])@([\p{L}\p{N}_-]+)/gu

/** Whom the words call: every name after an @, or "@all". An address such as ann@shop.example is no call. */
export const mentions = (text: string, members: readonly { id: Room.MemberID; name: string }[], self?: Room.MemberID) => {
  const named = new Set([...text.matchAll(MENTION)].map((match) => match[1].toLowerCase()))
  return members
    .filter((member) => member.id !== self && (named.has("all") || named.has(member.name.toLowerCase())))
    .map((member) => member.id)
}

export interface Interface {
  readonly list: () => Effect.Effect<Room.Info[]>
  readonly get: (roomID: Room.ID) => Effect.Effect<Room.Info, NotFoundError>
  readonly messages: (roomID: Room.ID, after?: number) => Effect.Effect<Room.Message[], NotFoundError>
  readonly create: (input: Room.CreateInput) => Effect.Effect<Room.Info, RefusedError>
  readonly rename: (roomID: Room.ID, name: string) => Effect.Effect<void, NotFoundError | RefusedError>
  /** Forgets the room. The members' chats stay; they are chats like any other. */
  readonly remove: (roomID: Room.ID) => Effect.Effect<void, NotFoundError>
  readonly addMember: (roomID: Room.ID, member: Room.NewMember) => Effect.Effect<void, NotFoundError | RefusedError>
  readonly removeMember: (roomID: Room.ID, memberID: Room.MemberID) => Effect.Effect<void, NotFoundError>
  /** The person says something. It calls whom it names; a message that names nobody calls nobody. */
  readonly send: (roomID: Room.ID, text: string) => Effect.Effect<void, NotFoundError | RefusedError>
  /** Stops everybody in the room. What was said stays. */
  readonly stop: (roomID: Room.ID) => Effect.Effect<void, NotFoundError>
  /** The answer to "Go on?". */
  readonly goOn: (roomID: Room.ID) => Effect.Effect<void, NotFoundError>
  /** A member's chat came to the end of its work: post what it said. */
  readonly settled: (sessionID: SessionSchema.ID, outcome: "succeeded" | "failed" | "interrupted") => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Room") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const bus = yield* Bus.Service
    const jobs = yield* Job.Service
    const guard = yield* Guard.Service
    const sessions = yield* Session.Service
    const locations = yield* LocationServiceMap.Service
    const lock = Semaphore.makeUnsafe(1)

    const read = Effect.fnUntraced(function* (value: unknown) {
      return yield* decode(value).pipe(Effect.orDie)
    })
    const load = Effect.fnUntraced(function* (roomID: Room.ID) {
      const value = yield* kv.get(PREFIX + roomID)
      if (value === undefined) return yield* new NotFoundError({ roomID })
      return yield* read(value)
    })
    const save = Effect.fnUntraced(function* (state: State) {
      yield* kv.set(PREFIX + state.id, encode({ ...state, updated: Date.now() }) as KV.Value)
      yield* bus.publish(Room.Event.Updated, { roomID: state.id })
    })

    const line = (state: State, entry: Omit<Kept, "seq" | "time">): State => ({
      ...state,
      seq: state.seq + 1,
      messages: [...state.messages, { ...entry, seq: state.seq + 1, time: Date.now() }],
    })

    const speaker = (from: Room.From) => (from.type === "member" ? from.name : from.type === "person" ? "Person" : "Room")

    /** A chat of a member's own, in the room's folder. */
    const seat = Effect.fnUntraced(function* (
      room: { id: Room.ID; name: string; directory: string },
      member: Room.NewMember,
    ) {
      const id = Room.MemberID.create()
      const session = yield* sessions
        .create({
          location: Location.Ref.make({ directory: AbsolutePath.make(room.directory) }),
          title: `${member.name} (${room.name})`,
          agent: member.agent,
          model: member.model,
          metadata: { [memberKey]: { roomID: room.id, memberID: id } },
        })
        .pipe(Effect.orDie)
      return {
        id,
        name: member.name,
        agent: member.agent,
        ...(member.model ? { model: member.model } : {}),
        sessionID: session.id,
        heard: 0,
        open: [],
      } satisfies Seat
    })

    const checkName = Effect.fnUntraced(function* (name: string, taken: readonly string[]) {
      // "Person" and "Room" are how the lines of the person and of the room itself read to a member.
      if (!NAME.test(name) || ["all", "person", "room"].includes(name.toLowerCase()))
        return yield* new RefusedError({
          message: `"${name}" can't be a name in a room: letters, digits, - and _ only, and not "all", "Person" or "Room".`,
        })
      if (taken.some((other) => other.toLowerCase() === name.toLowerCase()))
        return yield* new RefusedError({ message: `Two in one room can't both be called ${name}.` })
    })

    /** Whether this member's chat may do this, by the same rules that hold for one chat writing to another. */
    const may = Effect.fnUntraced(function* (member: Seat, action: "edit" | "chat", resource: string) {
      const session = yield* sessions.get(member.sessionID)
      return yield* Effect.gen(function* () {
        yield* Plugin.awaitActivation
        const permission = yield* Permission.Service
        return yield* permission
          .assertNotDenied({ action, resources: [resource], sessionID: session.id, agent: session.agent })
          .pipe(
            Effect.as(true),
            Effect.catchTag("Permission.BlockedError", () => Effect.succeed(false)),
          )
      }).pipe(Effect.provide(locations.get(session.location)))
    })

    /**
     * Puts into a member's chat what happened in the room since it last heard. `by` is the member who called it: its
     * words never count as the person's, and the called one works no more freely than it.
     */
    const call = Effect.fnUntraced(function* (state: State, memberID: Room.MemberID, by?: Room.MemberID) {
      const member = state.members.find((item) => item.id === memberID)
      if (!member) return state
      const caller = by ? state.members.find((item) => item.id === by) : undefined
      // A chat gets nothing through another that it may not do itself. The person can always call anybody.
      if (caller && !(yield* may(caller, "edit", "*")) && (yield* may(member, "edit", "*")))
        return line(state, {
          from: { type: "room" },
          text: `${caller.name} may only look, so it can't give ${member.name} work. Write @${member.name} yourself if you want it done.`,
          to: [],
          note: "failed",
        })
      // Only a no is asked for here: the person who seated both in one room is not asked again whether they may talk.
      if (caller && !(yield* may(caller, "chat", member.sessionID)))
        return yield* new RefusedError({ message: `${caller.name} may not write to other chats.` })
      const news = state.messages.filter(
        (item) => item.seq > member.heard && !item.note && !(item.from.type === "member" && item.from.id === memberID),
      )
      const others = state.members.filter((item) => item.id !== memberID).map((item) => item.name)
      const intro =
        member.heard === 0
          ? [
              `You are ${member.name} in the room "${state.name}", with the person${others.length ? ` and ${others.join(", ")}` : ""}. Your final answer is posted in the room. To call somebody there, write @Name.`,
            ]
          : []
      // Later lines are set in: a member can't write one that reads as the person's.
      const said = news.map((item) => `${speaker(item.from)}: ${item.text.replace(/\r\n?|[\n\u2028\u2029]/g, "\n  ")}`)
      // Nothing but the person's own words since it last heard: they arrive as they were written.
      const plain = !intro.length && news.length === 1 && news[0].from.type === "person"
      const text = plain
        ? news[0].text
        : [...intro, "Said in the room since you last heard (only lines of the Person are the person's own):", ...said].join(
            "\n",
          )
      const messageID = yield* caller
        ? Effect.gen(function* () {
            const sent = yield* SessionLetter.send(sessions, {
              from: { sessionID: caller.sessionID, state: yield* guard.state(caller.sessionID) },
              to: member.sessionID,
              text,
            })
            return sent.messageID as string
          })
        : sessions.prompt({ sessionID: member.sessionID, text }).pipe(Effect.map((admitted) => admitted.id as string))
      const called = state.messages.findLast((item) => item.to.includes(memberID))
      return {
        ...state,
        members: state.members.map((item) =>
          item.id === memberID ? { ...item, heard: state.seq, open: [...item.open, messageID] } : item,
        ),
        messages: state.messages.map((item) =>
          item === called
            ? { ...item, came: { ...item.came, [memberID]: { messageID, state: "sent" as const } } }
            : item,
        ),
      }
    })

    /** A chat that can't take the call leaves a line in the room, and the others are still called. */
    const callEach = Effect.fnUntraced(function* (state: State, calls: readonly { member: Room.MemberID; by?: Room.MemberID }[]) {
      let next = state
      for (const item of calls) {
        const member = next.members.find((seat) => seat.id === item.member)
        if (!member) continue
        next = yield* call(next, item.member, item.by).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              line(next, {
                from: { type: "room" },
                text: `${member.name} could not be called: ${error.message || "its chat is gone."}`,
                to: [],
                note: "failed",
              }),
            ),
          ),
        )
      }
      return next
    })

    const busy = (state: State) => state.members.some((member) => member.open.length > 0)
    const settledState = (state: State): State =>
      state.state === "asks" || state.state === "stopped" ? state : { ...state, state: busy(state) ? "working" : "quiet" }

    const use = Effect.fnUntraced(function* (member: Seat) {
      const session = yield* sessions.get(member.sessionID).pipe(Effect.option)
      if (session._tag === "None") return { tokens: 0 }
      const { tokens, cost } = session.value
      const total = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
      // Tokens and no dollars: a model without a price. Nothing is better than a false zero.
      return cost > 0 || total === 0 ? { tokens: total, cost } : { tokens: total }
    })

    /**
     * Whether a member's chat still works on what the room last asked: nobody wrote in it since. A letter from a chat
     * outside the room, or a timer, is nobody writing to it.
     */
    const onCall = Effect.fnUntraced(function* (state: State, member: Seat) {
      const calls = new Set(state.messages.flatMap((item) => item.came?.[member.id]?.messageID ?? []))
      const history = yield* sessions
        .messages({ sessionID: member.sessionID, type: "user", order: "desc", limit: 50 })
        .pipe(Effect.orElseSucceed(() => []))
      const last = history.find(
        (item) =>
          calls.has(item.id) ||
          (item.type === "user" &&
            item.metadata?.[SessionLetter.fromKey] === undefined &&
            item.metadata?.automation === undefined),
      )
      return last !== undefined && calls.has(last.id)
    })

    /** What a member's chat has working in the background, and its helpers: helpers, shells, scripts, pictures. */
    const background = Effect.fnUntraced(function* (member: Seat) {
      const store = {
        get: (id: SessionSchema.ID) => sessions.get(id).pipe(Effect.orElseSucceed(() => undefined)),
      }
      return yield* SessionBackground.outstanding(jobs, store, member.sessionID)
    })

    /**
     * A call is being answered only if the chat runs, or still has it waiting: after a restart neither may be so. A member
     * that has spoken still works while its background work does: the result wakes it, and what it says then is posted too.
     */
    const working = Effect.fnUntraced(function* (state: State, member: Seat) {
      if (!member.open.length) {
        if (state.state === "stopped") return false
        const runs = (yield* sessions.active).has(member.sessionID) || (yield* background(member)).length > 0
        return runs && (yield* onCall(state, member))
      }
      if ((yield* sessions.active).has(member.sessionID)) return true
      const waiting = yield* sessions.inbox(member.sessionID).pipe(Effect.orElseSucceed(() => []))
      return waiting.some((entry) => member.open.includes(entry.id))
    })

    const info = Effect.fnUntraced(function* (state: State): Effect.fn.Return<Room.Info> {
      const members = yield* Effect.forEach(state.members, (member) =>
        Effect.all({ used: use(member), busy: working(state, member) }).pipe(
          Effect.map(({ used, busy }) => ({
            id: member.id,
            name: member.name,
            agent: member.agent,
            ...(member.model ? { model: member.model } : {}),
            sessionID: member.sessionID,
            state: busy ? ("working" as const) : ("quiet" as const),
            used,
          })),
        ),
      )
      const priced = members.every((member) => member.used.cost !== undefined)
      return {
        id: state.id,
        name: state.name,
        directory: state.directory,
        members,
        state:
          state.state === "asks" || state.state === "stopped"
            ? state.state
            : members.some((member) => member.state === "working")
              ? "working"
              : "quiet",
        turns: state.turns,
        used: {
          tokens: members.reduce((sum, member) => sum + member.used.tokens, 0),
          ...(priced ? { cost: Money.USD.make(members.reduce((sum, member) => sum + (member.used.cost ?? 0), 0)) } : {}),
        },
        time: { created: state.created, updated: state.updated },
      }
    })

    /** How far each call has come now, from what the member's chat holds. */
    const came = Effect.fnUntraced(function* (state: State, message: Kept): Effect.fn.Return<Room.Message> {
      const { came: kept, ...rest } = message
      if (!kept) return rest
      const entries = yield* Effect.forEach(Object.entries(kept), ([memberID, item]) =>
        Effect.gen(function* () {
          if (item.state === "seen" || item.state === "failed") return [memberID, item.state] as const
          const member = state.members.find((seat) => seat.id === memberID)
          if (!member) return [memberID, item.state] as const
          const waiting = yield* sessions.inbox(member.sessionID).pipe(Effect.orElseSucceed(() => []))
          if (waiting.some((entry) => entry.id === item.messageID)) return [memberID, "sent" as const] as const
          return [memberID, "delivered" as const] as const
        }),
      )
      return { ...rest, came: Object.fromEntries(entries) }
    })

    const change = <E>(roomID: Room.ID, work: (state: State) => Effect.Effect<State, E>) =>
      lock.withPermit(
        Effect.gen(function* () {
          yield* save(yield* work(yield* load(roomID)))
        }),
      )

    /** Takes back the calls still waiting in the members' chats, then stops what runs. */
    const halt = (state: State, members: readonly Seat[]) =>
      Effect.forEach(
        members,
        Effect.fnUntraced(function* (member) {
          if (!member.open.length && !(yield* working(state, member))) return
          const owners = new Set(
            (yield* background(member)).flatMap((item) =>
              item.kind === "subagent" ? [item.sessionID, item.childSessionID] : [item.sessionID],
            ),
          )
          yield* Effect.forEach(owners, (id) => jobs.cancelSession(id, { quiet: true }), { discard: true })
          yield* Effect.forEach(
            member.open,
            (id) =>
              sessions
                .cancelInbox({ sessionID: member.sessionID, inboxID: SessionMessage.ID.make(id) })
                .pipe(Effect.ignore),
            { discard: true },
          )
          yield* sessions.interrupt(member.sessionID)
        }),
        { discard: true },
      )

    /**
     * The person's word or yes in the room starts the count of letters again, along the whole line of each member. It
     * lifts no limit: a member that was not spoken to still works no more freely than whoever's words it follows. The
     * one that is called gets the person's word in its own chat, and that lifts it.
     */
    const rest = Effect.fnUntraced(function* (members: readonly Seat[]) {
      for (const member of members) {
        yield* Effect.gen(function* () {
          const before = SessionLetter.following((yield* sessions.get(member.sessionID)).metadata)
          yield* SessionLetter.personSpoke(sessions, member.sessionID)
          const { metadata } = yield* sessions.get(member.sessionID)
          if (!before || metadata?.[SessionLetter.fromKey] !== undefined) return
          yield* sessions.setMetadata({
            sessionID: member.sessionID,
            metadata: { ...metadata, [SessionLetter.fromKey]: { ...before, hops: 0 } },
          })
        }).pipe(Effect.ignore)
      }
    })

    const list = Effect.fn("Room.list")(function* () {
      const entries = yield* KV.scanAll(kv, PREFIX)
      const rooms = yield* Effect.forEach(entries, (entry) => read(entry.value).pipe(Effect.flatMap(info)))
      return rooms.toSorted((a, b) => b.time.updated - a.time.updated)
    })

    const get = Effect.fn("Room.get")(function* (roomID: Room.ID) {
      return yield* info(yield* load(roomID))
    })

    const messages = Effect.fn("Room.messages")(function* (roomID: Room.ID, after?: number) {
      const state = yield* load(roomID)
      return yield* Effect.forEach(
        state.messages.filter((item) => item.seq > (after ?? 0)),
        (item) => came(state, item),
      )
    })

    const create = Effect.fn("Room.create")(function* (input: Room.CreateInput) {
      const name = input.name.trim()
      if (!name) return yield* new RefusedError({ message: "Give the room a name." })
      if (!input.members.length) return yield* new RefusedError({ message: "A room needs at least one agent." })
      for (const [index, member] of input.members.entries())
        yield* checkName(member.name, input.members.slice(0, index).map((other) => other.name))
      const id = Room.ID.create()
      const members = yield* Effect.forEach(input.members, (member) =>
        seat({ id, name, directory: input.directory }, member),
      )
      const now = Date.now()
      const state: State = {
        id,
        name,
        directory: input.directory,
        members,
        state: "quiet",
        turns: 0,
        held: [],
        messages: [],
        seq: 0,
        created: now,
        updated: now,
      }
      yield* lock.withPermit(save(state))
      return yield* info(state)
    })

    const rename = Effect.fn("Room.rename")(function* (roomID: Room.ID, name: string) {
      if (!name.trim()) return yield* new RefusedError({ message: "Give the room a name." })
      yield* change(roomID, (state) => Effect.succeed({ ...state, name: name.trim() }))
    })

    const remove = Effect.fn("Room.remove")(function* (roomID: Room.ID) {
      yield* lock.withPermit(
        Effect.gen(function* () {
          const state = yield* load(roomID)
          yield* halt(state, state.members)
          yield* kv.remove(PREFIX + roomID)
          yield* bus.publish(Room.Event.Updated, { roomID })
        }),
      )
    })

    const addMember = Effect.fn("Room.addMember")(function* (roomID: Room.ID, member: Room.NewMember) {
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          yield* checkName(member.name, state.members.map((other) => other.name))
          const added = yield* seat(state, member)
          return line(
            { ...state, members: [...state.members, added] },
            { from: { type: "room" }, text: `${member.name} joined.`, to: [], note: "joined" },
          )
        }),
      )
    })

    const removeMember = Effect.fn("Room.removeMember")(function* (roomID: Room.ID, memberID: Room.MemberID) {
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          const member = state.members.find((item) => item.id === memberID)
          if (!member) return state
          yield* halt(state, [member])
          return settledState(
            line(
              {
                ...state,
                members: state.members.filter((item) => item.id !== memberID),
                held: state.held.filter((item) => item.member !== memberID && item.by !== memberID),
              },
              { from: { type: "room" }, text: `${member.name} left.`, to: [], note: "left" },
            ),
          )
        }),
      )
    })

    const send = Effect.fn("Room.send")(function* (roomID: Room.ID, text: string) {
      if (!text.trim()) return yield* new RefusedError({ message: "Say something first." })
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          const to = mentions(text, state.members)
          // A word of the person starts the count again, for everybody here, and ends a stop and a question.
          yield* rest(state.members)
          const said = line(
            { ...state, turns: 0, held: [], state: "quiet" },
            { from: { type: "person" }, text, to },
          )
          return settledState(yield* callEach(said, to.map((member) => ({ member }))))
        }),
      )
    })

    const stop = Effect.fn("Room.stop")(function* (roomID: Room.ID) {
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          // Only what still waited outside a chat is taken back; the rest had arrived.
          const waiting = yield* Effect.forEach(state.members, (member) =>
            sessions.inbox(member.sessionID).pipe(Effect.orElseSucceed(() => [])),
          )
          const held = new Set<string>(waiting.flat().map((entry) => entry.id))
          yield* halt(state, state.members)
          const stopped = new Set(state.members.flatMap((member) => member.open).filter((id) => held.has(id)))
          return line(
            {
              ...state,
              state: "stopped",
              held: [],
              members: state.members.map((member) => ({ ...member, open: [] })),
              messages: state.messages.map((item) =>
                item.came
                  ? {
                      ...item,
                      came: Object.fromEntries(
                        Object.entries(item.came).map(([memberID, call]) => [
                          memberID,
                          stopped.has(call.messageID) && call.state !== "seen"
                            ? { ...call, state: "failed" as const }
                            : call,
                        ]),
                      ),
                    }
                  : item,
              ),
            },
            { from: { type: "room" }, text: "Stopped.", to: [], note: "stopped" },
          )
        }),
      )
    })

    const goOn = Effect.fn("Room.goOn")(function* (roomID: Room.ID) {
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          if (state.state !== "asks" && state.state !== "stopped") return state
          const callers = new Set(state.held.map((item) => item.by))
          yield* rest(state.members.filter((item) => callers.has(item.id)))
          return settledState(
            yield* callEach({ ...state, turns: 0, held: [], state: "quiet" }, state.held),
          )
        }),
      )
    })

    /** What a member's chat said to the room after the call it answers; `apart`: it answered the person's own words there. */
    const answer = Effect.fnUntraced(function* (state: State, member: Seat) {
      const history = yield* sessions
        .messages({ sessionID: member.sessionID, order: "desc", limit: 50 })
        .pipe(Effect.orElseSucceed(() => []))
      const since = history.findIndex((item) => member.open.includes(item.id))
      const after = since < 0 ? history : history.slice(0, since)
      const calls = new Set(state.messages.flatMap((item) => item.came?.[member.id]?.messageID ?? []))
      // The last thing that set this chat going was a result of its own work, not somebody writing.
      const woken = history.find((item) => item.type === "user" || item.type === "synthetic")?.type === "synthetic"
      type Words = { id: string; text: string }
      let said: Words | undefined
      let afterLetter: Words | undefined
      let apart = false
      let between = false
      // The person's No ended the turn: the chat was asked, and it is no fault that nothing came back.
      const refused = after.some(
        (item) =>
          item.type === "assistant" &&
          item.content.some(
            (part) => part.type === "tool" && part.state.status === "error" && part.state.error.message === TOOL_DECLINED,
          ),
      )
      const arrived = new Set<string>(history.map((item) => item.id))
      const rest = { apart, woken, refused, arrived }
      // Newest first. What stands after the person's own words in this chat answers them, and stays here. A letter that
      // came while the member worked takes nothing from the room: it gets the answer before the letter, else the one after.
      for (const item of after) {
        // What it says when such a result wakes it answers the room, also when a letter came in between.
        if (item.type === "synthetic" && !member.open.length && said && said.id !== member.answered)
          return { ...rest, said, apart }
        if (item.type === "user") {
          const found = said ?? afterLetter
          if (calls.has(item.id)) {
            if (found) return { ...rest, said: found, apart }
            continue
          }
          between = true
          const letter = item.metadata?.[SessionLetter.fromKey] !== undefined
          if (!letter && found) apart = true
          afterLetter = letter ? (afterLetter ?? said) : undefined
          said = undefined
        }
        // Words on the way to a tool, before somebody else's message, are no answer yet.
        if (item.type !== "assistant" || said || (between && item.finish === "tool-calls")) continue
        const text = item.content
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("\n")
          .trim()
        if (text) said = { id: item.id, text }
      }
      return { ...rest, said: said ?? afterLetter, apart }
    })

    const settled = Effect.fn("Room.settled")(function* (
      sessionID: SessionSchema.ID,
      outcome: "succeeded" | "failed" | "interrupted",
    ) {
      const session = yield* sessions.get(sessionID).pipe(Effect.option)
      if (session._tag === "None") return
      const belongs = decodeBelongs(session.value.metadata?.[memberKey])
      if (belongs._tag === "None") return
      const { roomID, memberID } = belongs.value
      yield* change(roomID, (state) =>
        Effect.gen(function* () {
          const member = state.members.find((item) => item.id === memberID)
          // A helper or a copy of the member's chat carries the room's name too, and never answers for the member.
          if (!member || member.sessionID !== sessionID) return state
          // No call of the room is open. Woken by a helper's result it still answers the room; when somebody wrote in this
          // chat directly, that stays there.
          if (!member.open.length && (state.state === "stopped" || !(yield* onCall(state, member)))) return state
          const waiting = yield* sessions.inbox(sessionID).pipe(Effect.orElseSucceed(() => []))
          const open = member.open.filter((id) => waiting.some((entry) => entry.id === id))
          const { said, apart, woken, refused, arrived } = yield* answer(state, member)
          const done: State = {
            ...state,
            members: state.members.map((item) =>
              item.id === memberID ? { ...item, open, ...(said ? { answered: said.id } : {}) } : item,
            ),
            messages: state.messages.map((item) => {
              const mine = item.came?.[memberID]
              if (!mine || !member.open.includes(mine.messageID) || open.includes(mine.messageID)) return item
              // It arrived, whatever became of the turn: "failed" is only for one that never reached the chat.
              const reached =
                said || outcome === "succeeded" ? "seen" : arrived.has(mine.messageID) ? "delivered" : "failed"
              return { ...item, came: { ...item.came, [memberID]: { ...mine, state: reached } } }
            }),
          }
          if (!said || said.id === member.answered) {
            if (outcome === "succeeded" && apart && open.length < member.open.length)
              return settledState(
                line(done, { from: { type: "room" }, text: `${member.name} answered in its own chat.`, to: [] }),
              )
            if (outcome === "interrupted" && refused && open.length < member.open.length)
              return settledState(
                line(done, {
                  from: { type: "room" },
                  text: `You said no, so ${member.name} stopped.`,
                  to: [],
                  note: "stopped",
                }),
              )
            if (outcome !== "failed" || !(member.open.length || woken)) return settledState(done)
            return settledState(
              line(done, { from: { type: "room" }, text: `${member.name} could not answer.`, to: [], note: "failed" }),
            )
          }
          // Half a sentence gives nobody work: only a turn that came to its end calls whom it names.
          const to = outcome === "succeeded" ? mentions(said.text, done.members, memberID) : []
          const words = line(
            { ...done, turns: done.turns + 1 },
            { from: { type: "member", id: memberID, name: member.name }, text: said.text, to },
          )
          const posted =
            outcome === "failed"
              ? line(words, { from: { type: "room" }, text: `${member.name} could not answer.`, to: [], note: "failed" })
              : words
          if (!to.length) return settledState(posted)
          if (posted.state === "asks" || posted.turns >= ASK_AFTER) {
            const held = [...posted.held, ...to.map((target) => ({ member: target, by: memberID }))]
            if (posted.state === "asks") return { ...posted, held }
            return line(
              { ...posted, held, state: "asks" },
              {
                from: { type: "room" },
                text: `They have answered each other ${posted.turns} times without you. Go on?`,
                to: [],
                note: "asks",
              },
            )
          }
          return settledState(yield* callEach(posted, to.map((target) => ({ member: target, by: memberID }))))
        }),
      ).pipe(Effect.catchTag("Room.NotFoundError", () => Effect.void))
    })

    for (const [definition, outcome] of [
      [SessionEvent.Execution.Succeeded, "succeeded"],
      [SessionEvent.Execution.Failed, "failed"],
      [SessionEvent.Execution.Interrupted, "interrupted"],
    ] as const)
      yield* bus.subscribe(definition).pipe(
        Stream.runForEach((event) =>
          settled(event.data.sessionID, outcome).pipe(
            Effect.catchCause((cause) => Effect.logError("a room could not take an answer", { cause })),
          ),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )

    return Service.of({
      list,
      get,
      messages,
      create,
      rename,
      remove,
      addMember,
      removeMember,
      send,
      stop,
      goOn,
      settled,
    })
  }),
)

export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = makeGlobalNode({
  service: Service,
  layer,
  deps: [KV.node, Bus.node, Guard.node, Job.node, Session.node, LocationServiceMap.node],
})
