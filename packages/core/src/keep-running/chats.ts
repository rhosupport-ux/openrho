/**
 * The chats of a move: one chat and every helper below it. Here they are held, packed, put in their place on the
 * other computer still held, and taken back. What a chat may do without asking never travels, in either direction.
 */
export * as MoveChats from "./chats.js"

import { and, eq, gte, inArray, sql } from "drizzle-orm"
import { Context, Effect, Layer, Schema } from "effect"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Database } from "../database/database.js"
import { Job } from "../job.js"
import type { Location } from "../location.js"
import { Session } from "../session.js"
import { SessionExecution } from "../session/execution.js"
import { SessionInbox } from "../session/inbox.js"
import { SessionMessageTable } from "../session/sql.js"
import { SessionStore } from "../session/store.js"
import { SessionTransfer } from "../session/transfer.js"

export class RefusedError extends Schema.TaggedError<RefusedError>()("MoveChats.RefusedError", {
  message: Schema.String,
}) {}

/** What still works in a chat or its helpers, so it cannot be held yet. */
export type Busy = "working" | "messages" | "background"

type To = { readonly move: string; readonly to: string }
type Placed = To & {
  /** Where a chat that worked in this folder works on this computer. */
  readonly location: (was: string) => Location.Ref
}
type NotTaken =
  | RefusedError
  | SessionTransfer.DivergedError
  | SessionTransfer.ImportConflictError
  | SessionTransfer.MessageConflictError
  | Session.NotFoundError
  | Session.ClosedError

export interface Interface {
  /** The chat first, then its helpers, each after the one that made it. */
  readonly family: (root: Session.ID) => Effect.Effect<readonly Session.ID[], Session.NotFoundError>
  readonly busy: (root: Session.ID) => Effect.Effect<readonly Busy[], Session.NotFoundError>
  /** Nothing starts in them from here on. What ran when this was asked still ends: ask `busy` again after it. */
  readonly hold: (
    root: Session.ID,
    away: To,
  ) => Effect.Effect<readonly Session.ID[], RefusedError | Session.NotFoundError>
  /** What this move left here is an old copy from now on: it stays held, and may be deleted. */
  readonly over: (move: string) => Effect.Effect<void>
  /** They run here again, and take up what waited for them. */
  readonly release: (move: string) => Effect.Effect<void>
  /** Without what the person undid here, unless `whole`: that is how it is kept at home. */
  readonly pack: (
    root: Session.ID,
    options?: { readonly whole?: boolean },
  ) => Effect.Effect<readonly SessionTransfer.Data[], Session.NotFoundError | Session.MessageDecodeError>
  /** Puts chats that arrived here, held. What this move left here before is replaced: the one that arrives counts. */
  readonly place: (data: readonly SessionTransfer.Data[], at: Placed) => Effect.Effect<void, NotTaken>
  /** Whether `take` would take these: looked at before anything of the person's is touched. */
  readonly fits: (
    data: readonly SessionTransfer.Data[],
    at: To & { readonly root: Session.ID },
  ) => Effect.Effect<void, RefusedError | SessionTransfer.MessageConflictError>
  /**
   * Takes back what `root` and its helpers became elsewhere. Nothing of another chat is touched. Where a chat here is
   * not the beginning of what comes back (a message undone there), the one that comes back counts.
   */
  readonly take: (
    data: readonly SessionTransfer.Data[],
    at: Placed & { readonly root: Session.ID },
  ) => Effect.Effect<void, NotTaken>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/MoveChats") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const store = yield* SessionStore.Service
    const execution = yield* SessionExecution.Service
    const inbox = yield* SessionInbox.Service
    const jobs = yield* Job.Service
    const { db } = yield* Database.Service
    const transfer = yield* SessionTransfer.Service

    const family = Effect.fn("MoveChats.family")(function* (root: Session.ID) {
      yield* sessions.get(root)
      const ids: Session.ID[] = [root]
      // Grows while it is walked, so each helper stands after the chat that made it.
      for (const id of ids) {
        const children = yield* store.list({ parentID: id, order: "asc" })
        ids.push(...children.map((child) => child.id).filter((child) => !ids.includes(child)))
      }
      return ids
    })

    /** Without the rules that let something through: on the other computer each has to be said again. */
    const careful = (data: SessionTransfer.Data): SessionTransfer.Data => {
      const permissions = data.info.permissions?.filter((rule) => rule.effect !== "allow")
      return {
        ...data,
        info: { ...data.info, away: undefined, permissions: permissions?.length ? permissions : undefined },
      }
    }

    /** Without what the person undid: here it can still be brought back, so it stays, and there it is gone. */
    const undone = (data: SessionTransfer.Data): SessionTransfer.Data => {
      const at = data.messages.findIndex((message) => message.id === data.info.revert?.messageID)
      return at < 0 ? data : { info: { ...data.info, revert: undefined }, messages: data.messages.slice(0, at) }
    }

    /** One chat that is not here yet, or one this same move put here before a stop. */
    const arrive = Effect.fnUntraced(function* (data: SessionTransfer.Data, at: Placed) {
      const away = { move: at.move, to: at.to }
      if (!(yield* store.get(data.info.id))) {
        yield* transfer.import({ data: careful(data), location: at.location(data.info.location.directory), away })
        return
      }
      if ((yield* store.away(data.info.id))?.move !== at.move)
        return yield* new RefusedError({ message: "A chat with this name tag is already at work here" })
      yield* transfer.append({ data, replace: true })
    })

    /** Whether each chat hangs below the first one, by what was sent alone. */
    const oneFamily = (data: readonly SessionTransfer.Data[], root: Session.ID | undefined) => {
      const known = new Set(root ? [root] : [])
      return (
        data[0]?.info.id === root &&
        data.slice(1).every(({ info }) => {
          if (!info.parentID || !known.has(info.parentID) || known.has(info.id)) return false
          known.add(info.id)
          return true
        })
      )
    }

    const fits = Effect.fn("MoveChats.fits")(function* (
      data: readonly SessionTransfer.Data[],
      at: To & { readonly root: Session.ID },
    ) {
      const foreign = new RefusedError({ message: "A chat came back that does not belong to this one" })
      if (!oneFamily(data, at.root)) return yield* foreign
      for (const item of data) {
        const here = yield* store.get(item.info.id)
        if (here && (yield* store.away(item.info.id))?.move !== at.move) return yield* foreign
        yield* transfer.fits(item)
      }
    })

    return Service.of({
      family,
      fits,
      busy: Effect.fn("MoveChats.busy")(function* (root) {
        const ids = yield* family(root)
        const found = new Set<Busy>()
        const running = yield* jobs.backgroundJobs
        if (running.some((job) => job.status === "running" && ids.includes(job.sessionID))) found.add("background")
        for (const id of ids) {
          if (yield* execution.isActive(id)) found.add("working")
          if ((yield* inbox.list(id)).some((item) => item.type !== "synthetic")) found.add("messages")
        }
        // A command the person started in the chat. One from before this engine began died with the last engine.
        const commands = yield* db
          .select({ id: SessionMessageTable.id })
          .from(SessionMessageTable)
          .where(
            and(
              inArray(SessionMessageTable.session_id, [...ids]),
              eq(SessionMessageTable.type, "shell"),
              sql`json_extract(${SessionMessageTable.data}, '$.status') = 'running'`,
              gte(SessionMessageTable.time_created, Math.floor(performance.timeOrigin)),
            ),
          )
          .limit(1)
          .all()
          .pipe(Effect.orDie)
        if (commands.length > 0) found.add("background")
        return [...found]
      }),
      hold: Effect.fn("MoveChats.hold")(function* (root, away) {
        const ids = yield* family(root)
        // The chat itself first: with it held, nothing here makes another helper.
        for (const id of ids) {
          // A note of ours that waits for the next message, as a finished command leaves one: it goes in now, and along.
          const waiting = yield* inbox.list(id)
          if (waiting.length > 0 && waiting.every((item) => item.type === "synthetic"))
            yield* inbox.promote(id, "steer")
          if ((yield* store.hold([id], away)).length > 0) continue
          return yield* new RefusedError({ message: "This chat is already on its way to another computer" })
        }
        return ids
      }),
      over: store.over,
      release: Effect.fn("MoveChats.release")(function* (move) {
        const ids = yield* store.letGo(move)
        for (const id of ids) if ((yield* inbox.list(id)).length > 0) yield* execution.wake(id)
      }),
      pack: Effect.fn("MoveChats.pack")(function* (root, options) {
        const ids = yield* family(root)
        return yield* Effect.forEach(ids, (sessionID) =>
          transfer.export({ sessionID }).pipe(Effect.map((data) => careful(options?.whole ? data : undone(data)))),
        )
      }),
      place: Effect.fn("MoveChats.place")(function* (data, at) {
        if (!oneFamily(data, data[0]?.info.id))
          return yield* new RefusedError({ message: "A chat came without its own" })
        for (const { info } of data)
          if ((yield* store.get(info.id)) && (yield* store.away(info.id))?.move !== at.move)
            return yield* new RefusedError({ message: "A chat with this name tag is already at work here" })
        // Its helpers go with it, so one deleted where it comes from is gone here too.
        yield* sessions
          .remove(data[0]!.info.id, { move: at.move })
          .pipe(Effect.catchTag("Session.NotFoundError", () => Effect.void))
        for (const item of data)
          yield* arrive(item === data[0] ? { ...item, info: { ...item.info, parentID: undefined } } : item, at)
      }),
      take: Effect.fn("MoveChats.take")(function* (data, at) {
        // All of it is looked at before any of it is written.
        yield* fits(data, at)
        yield* Effect.forEach(data, (item) => arrive(item, at), { discard: true })
      }),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [
    Database.node,
    Session.node,
    SessionStore.node,
    SessionExecution.node,
    SessionInbox.node,
    Job.node,
    SessionTransfer.node,
  ],
})
