/**
 * Keep It Running: a chat with its folder, helpers and timers goes on at an always-on server, and comes back. The
 * order of things is handover.ts; here are the two ends of it, what each keeps on disk, and the line between them.
 *
 * Only this computer asks. A server answers, and only one that our setup made a server (`machine-provisioned.json`)
 * takes a chat in at all.
 */
export * as KeepRunning from "./service.js"

import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { Automation as AutomationSchema } from "@openrho/schema/automation"
import { Session as SessionSchema } from "@openrho/schema/session"
import { Context, DateTime, Effect, Latch, Layer, Schema, Stream } from "effect"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Global } from "@openrho/util/global"
import { Automation } from "../automation.js"
import { Bus } from "../bus.js"
import { Location } from "../location.js"
import { Project } from "../project.js"
import type { ComputerCall } from "../rho/computers.js"
import { readProvisionedMachine } from "../rho/machine.js"
import { RhoPanels } from "../rho/panels.js"
import { AbsolutePath } from "../schema.js"
import { Session } from "../session.js"
import { SessionEvent } from "../session/event.js"
import { SessionMessage } from "../session/message.js"
import { SessionTransfer } from "../session/transfer.js"
import { MoveChats } from "./chats.js"
import { MoveFolder } from "./folder.js"
import { Handover } from "./handover.js"

/** Where a server answers. The same path is on the relay's list. */
export const ROUTE = "/api/experimental/keep-running"

/** One request to another computer of the account; null while signed out. A test puts its own line here. */
export const Line = Context.Reference<(call: ComputerCall) => Promise<Response | null>>("@openrho/KeepRunning/Line", {
  defaultValue: () => (call) => RhoPanels.computer(call),
})

/** The account's other computers and what it rents; null while signed out. */
export const Account = Context.Reference<{
  readonly computers: () => Promise<{ readonly computers: readonly Computer[] } | null>
  readonly servers: () => Promise<{ readonly servers: readonly Rented[] } | null>
}>("@openrho/KeepRunning/Account", {
  defaultValue: () => ({ computers: RhoPanels.computers, servers: RhoPanels.servers }),
})
type Computer = { readonly id: string; readonly name: string; readonly online: boolean }
type Rented = { readonly id: string; readonly name?: string; readonly nextBillAt?: string; readonly endsAt?: string }
/** Our setup names a server's own computer after it. */
const ownName = (server: Rented) => `rhobear-own-space-${server.id.slice(0, 8)}`

const MOVE = /^mov_[0-9a-f]{32}$/
const nullable = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema)

/** A timer as it travels. Read with a schema, because on the way back it comes from a computer that may not be ours. */
const Timer = Schema.Struct({
  id: AutomationSchema.ID,
  session_id: nullable(SessionSchema.ID),
  directory: Schema.String,
  name: Schema.String,
  trigger: AutomationSchema.Trigger,
  tz: Schema.String,
  action: AutomationSchema.Action,
  status: AutomationSchema.Status,
  next_due_at: nullable(Schema.Int),
  expires_at: nullable(Schema.Int),
  run_count: Schema.Int,
  failures: Schema.Int,
  last_run_at: nullable(Schema.Int),
  last_due_at: nullable(Schema.Int),
  last_message_id: nullable(SessionMessage.ID),
  last_outcome: nullable(AutomationSchema.Outcome),
  last_output: nullable(Schema.String),
  retry_at: nullable(Schema.Int),
  state: nullable(Schema.Json),
  event_position: nullable(Schema.Json),
  time_created: Schema.Int,
  time_updated: Schema.Int,
})
const Run = Schema.Struct({
  automation_id: AutomationSchema.ID,
  run: Schema.Int,
  at: Schema.Int,
  outcome: AutomationSchema.Outcome,
  session_id: nullable(SessionSchema.ID),
  message_id: nullable(SessionMessage.ID),
  usage_known: Schema.Boolean,
  tokens_input: Schema.Int,
  tokens_output: Schema.Int,
  tokens_reasoning: Schema.Int,
  tokens_cache_read: Schema.Int,
  tokens_cache_write: Schema.Int,
  cost: Schema.Finite,
  time_updated: Schema.Int,
})

/** Everything but the bytes of the files. It travels in pieces like they do. */
const Document = Schema.Struct({
  format: Schema.Int,
  move: Schema.String,
  /** The folder where it comes from, so paths in it can be found again. */
  folder: Schema.String,
  parcel: MoveFolder.Parcel,
  chats: Schema.Array(SessionTransfer.Data),
  timers: Schema.Struct({ automations: Schema.Array(Timer), runs: Schema.Array(Run) }),
})
type Document = typeof Document.Type
const encode = Schema.encodeSync(Schema.fromJsonString(Document))
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Document))
const encodeChats = Schema.encodeSync(Schema.Array(SessionTransfer.Data))
const written = (value: Document) => {
  try {
    return encode(value)
  } catch (error) {
    throw new Final(`Something in this chat cannot travel: ${said(error)}`)
  }
}
const Body = Schema.Struct({ document: Schema.Array(MoveFolder.Piece) })
const documentOf = Schema.decodeUnknownSync(Body)

export type Machine = { readonly id: string; readonly name: string }
export type Server = Machine & {
  /** `old`: its OpenRho does not know these moves yet. */
  readonly state: "ready" | "offline" | "old"
  readonly nextBillAt?: string
  readonly endsAt?: string
}
export type Moved = {
  readonly sessionID: Session.ID
  readonly step: Handover.HomeStep
  readonly machine: Machine
  /** What it is on its way to, while it is. */
  readonly want?: Want
  /** What it waits for before it can be held. */
  readonly busy?: readonly string[]
  /** Why the last try stopped, in words. It goes on by itself unless `stopped` is set. */
  readonly error?: string
  readonly stopped?: boolean
  readonly bytes?: { readonly done: number; readonly all: number }
  /** When what is new there was last fetched, in milliseconds. */
  readonly copied?: number
  /** What came back, once it did. */
  readonly brought?: MoveFolder.Brought
}
export type Looked = {
  readonly folder: string
  readonly files: number
  readonly bytes: number
  readonly keys: readonly string[]
  readonly left: readonly MoveFolder.Left[]
  readonly helpers: number
  readonly timers: readonly { readonly name: string; readonly command: boolean }[]
  readonly busy: readonly string[]
  /** Why it cannot go at all. */
  readonly refused?: string
}

export class MoveError extends Schema.TaggedError<MoveError>()("KeepRunning.MoveError", { message: Schema.String }) {}
/** The answer cannot change by asking again. */
class Final extends Error {}
/** The account does not know this computer any more: nobody can reach it again. */
class Gone extends Final {}
/** The server answered, and says why it cannot. */
class Told extends Error {}
/** A chat that could not be sent for this long goes on at home: its timers wait for nobody. */
const PATIENCE = 10 * 60_000
const COPY_EVERY = 10 * 60_000
/** A server that was given up may work on: it is asked soon, and never less often than this while it does not answer. */
const TELL_FIRST = 5_000
const TELL_AT_LEAST = 20_000

export interface Interface {
  readonly list: Effect.Effect<readonly Moved[]>
  /** The account's servers a chat can go to; null while signed out. */
  readonly servers: Effect.Effect<readonly Server[] | null, MoveError>
  readonly look: (sessionID: Session.ID) => Effect.Effect<Looked, MoveError>
  /** Begins, or goes on. It works on by itself after this answers, also after a restart. */
  readonly go: (input: {
    readonly sessionID: Session.ID
    readonly machine: Machine
    readonly keys?: readonly string[]
  }) => Effect.Effect<Moved, MoveError>
  readonly back: (sessionID: Session.ID) => Effect.Effect<Moved, MoveError>
  /** Fetches what is new there now. It is done by itself every few minutes. */
  readonly copy: (sessionID: Session.ID) => Effect.Effect<Moved, MoveError>
  readonly giveUp: (sessionID: Session.ID) => Effect.Effect<Moved, MoveError>
  /** The person said that the server is gone. */
  readonly runHere: (sessionID: Session.ID) => Effect.Effect<Moved, MoveError>
  /** Whether this computer is a server that takes chats in. */
  readonly takesIn: () => boolean
  /** A server's answer to one step. `wait` means: it works on it, ask the same again. */
  readonly answer: (step: string, input: unknown) => Effect.Effect<{ readonly status: number; readonly body: unknown }>
  readonly keepPiece: (move: string, sha256: string, bytes: Uint8Array) => Effect.Effect<boolean>
  readonly readPiece: (move: string, sha256: string) => Effect.Effect<Uint8Array | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/KeepRunning") {}

/** The newest copy of a chat that works elsewhere. */
type Last = {
  readonly round: number
  readonly seen: string
  readonly load: Handover.Load
  readonly at: number
  /** Why the server could not make a newer one since, though it answered. */
  readonly failed?: string
}
type Meta = { readonly machine: Machine; readonly keys: readonly string[]; readonly want?: Want }
type Want = "go" | "back"
/** A server that was given up out of reach. It may still work on this chat, and hears that it is over. */
type Left = {
  readonly machine: Machine
  readonly move: string
  readonly round: number
  /** The person deleted the chat: its old copy there goes too. */
  readonly forget?: boolean
}

const readJson = async <A>(file: string): Promise<A | undefined> => {
  const text = await fs.readFile(file, "utf8").catch((error: { code?: string }) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  return text === undefined ? undefined : (JSON.parse(text) as A)
}
/** On disk when it returns: written beside its place, flushed, then put there. */
const saveJson = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const handle = await fs.open(file + ".part", "w", 0o600)
  try {
    await handle.writeFile(JSON.stringify(value))
    await handle.sync()
  } finally {
    await handle.close()
  }
  await fs.rename(file + ".part", file)
}
const fresh = async (dir: string) => {
  await fs.rm(dir, { recursive: true, force: true })
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** The same place below another folder; what was outside the folder becomes the folder itself. */
export function moved(was: string, from: string, to: string) {
  const rules = /^[A-Za-z]:[\\/]/.test(from) ? path.win32 : path.posix
  const below = rules.relative(from, was)
  if (!below || rules.isAbsolute(below) || below.split(rules.sep)[0] === "..") return to
  return path.join(to, ...below.split(rules.sep))
}

/** One after another for the same name. */
function queue() {
  const last = new Map<string, Promise<unknown>>()
  const add = <A>(name: string, act: () => Promise<A>): Promise<A> => {
    const next = (last.get(name) ?? Promise.resolve()).then(act, act)
    last.set(name, next)
    return next
  }
  return Object.assign(add, { idle: () => Promise.allSettled(last.values()) })
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const sessions = yield* Session.Service
    const chats = yield* MoveChats.Service
    const timers = yield* Automation.Service
    const projects = yield* Project.Service
    const line = yield* Line
    const account = yield* Account
    const run = Effect.runPromiseWith(yield* Effect.context<never>())
    const scope = yield* Effect.scope
    const bus = yield* Bus.Service
    const base = path.join(global.data, "keep-running")
    // Closing ends the call that is on the line; what is on disk goes on after the restart.
    const closing = new AbortController()
    const takesIn = () => readProvisionedMachine(global.data) !== null

    const document = async (dir: string, load: Handover.Load, expect: { move: string }) => {
      const parts = documentOf(load.body).document
      const text = Buffer.concat(await Promise.all(parts.map((piece) => MoveFolder.piece({ store: dir }, piece))))
      const read = decode(text.toString())
      if (read.format !== Handover.FORMAT || read.move !== expect.move || read.parcel.move !== expect.move)
        throw new Final("This is another move")
      return read
    }
    const seal = async (store: string, value: Document): Promise<Handover.Load> => {
      const pieces = await MoveFolder.cut(store, written(value))
      return { pieces: [...value.parcel.pieces, ...pieces], body: { document: pieces } }
    }
    const family = async (root: Session.ID) => run(chats.family(root))
    const projectOf = (folder: string) => run(projects.resolve(AbsolutePath.make(folder)))
    const at = (from: string, to: string) => (was: string) =>
      Location.Ref.make({ directory: AbsolutePath.make(moved(was, from, to)) })
    const word = (id: SessionMessage.ID, text: string): SessionMessage.Info => ({
      id,
      type: "synthetic",
      text,
      time: { created: DateTime.nowUnsafe() },
    })
    /** Every timer belongs to a chat that came with it. */
    const ownTimers = (read: Document) => {
      const ids = new Set(read.chats.map((chat) => chat.info.id))
      if (read.timers.automations.some((timer) => !timer.session_id || !ids.has(timer.session_id)))
        throw new Final("A timer came that belongs to another chat")
    }

    // ---- The server's end ----

    const here = (move: string) => path.join(base, "here", move)
    const hereFile = (move: string, name: string) => path.join(here(move), name)
    type Placed = {
      readonly folder: string
      readonly round: number
      readonly note: SessionMessage.ID
      readonly done?: boolean
    }

    const far = (move: string): Handover.Far =>
      Handover.server({
        read: () => readJson(hereFile(move, "journal.json")),
        save: (next) => saveJson(hereFile(move, "journal.json"), next),
        missing: async (load) => {
          await fs.mkdir(hereFile(move, "in"), { recursive: true, mode: 0o700 })
          return MoveFolder.missing(hereFile(move, "in"), load)
        },
        async place(load) {
          const store = hereFile(move, "in")
          const read = await document(store, load, { move })
          ownTimers(read)
          const round = (await readJson<Handover.FarJournal>(hereFile(move, "journal.json")))!.round
          let placed = await readJson<Placed>(hereFile(move, "placed.json"))
          if (placed?.round !== round) {
            // What stood here from an earlier round is put aside, not deleted: it may hold files that never travelled.
            if (placed && existsSync(placed.folder)) {
              const old = await fresh(hereFile(move, "old"))
              // And what was said here after a computer went on without this server: it never travelled either.
              const before = await readJson<{ root: Session.ID }>(hereFile(move, "went.json"))
              if (before && !(await gone(before.root)))
                await saveJson(
                  path.join(old, "chats.json"),
                  encodeChats(await run(chats.pack(before.root, { whole: true }))),
                )
              await fs.rename(placed.folder, path.join(old, path.basename(placed.folder)))
            }
            placed = {
              folder: placed?.folder ?? (await freeFolder(read.folder)),
              round,
              note: SessionMessage.ID.create(),
            }
            await saveJson(hereFile(move, "placed.json"), placed)
          }
          // Deleted here on an earlier round, and sent anew.
          await fs.rm(hereFile(move, "deleted"), { force: true })
          const { folder, note } = placed
          if (!existsSync(folder)) await MoveFolder.unpack({ ...read.parcel, store }, folder)
          const [first, ...helpers] = read.chats
          const to = "the computer it came from"
          const said = word(
            note,
            `This chat now works on an always-on server. Its folder is ${folder} here; it was ${read.folder}. ` +
              "Programs, connectors and files that did not come along may be missing: check before you count on them.",
          )
          await run(
            chats.place([{ ...first!, messages: [...first!.messages, said] }, ...helpers], {
              move,
              to,
              location: at(read.folder, folder),
            }),
          )
          const project = await projectOf(folder)
          await run(
            timers.place(read.timers as Automation.Carried, {
              move,
              projectID: project.id,
              directory: (was) => moved(was, read.folder, folder),
            }),
          )
          await saveJson(hereFile(move, "went.json"), {
            root: first!.info.id,
            ids: read.chats.map((chat) => chat.info.id),
            folder,
            parcel: read.parcel,
          })
        },
        async start() {
          await run(chats.release(move))
          await run(timers.release(move))
        },
        async hold() {
          const { root } = (await readJson<{ root: Session.ID }>(hereFile(move, "went.json")))!
          return hold(root, { move, to: "the computer it came from" })
        },
        async halt() {
          const went = await readJson<{ root: Session.ID; ids: readonly Session.ID[] }>(hereFile(move, "went.json"))
          // It was offered and never put in its place.
          if (!went) return
          // Deleted here meanwhile: only its timers are left to stop, and nobody has to ask again.
          const ids = existsSync(hereFile(move, "deleted"))
            ? went.ids
            : await run(chats.hold(went.root, { move, to: "the computer it came from" }))
          await run(timers.hold(ids, move))
        },
        pack: () => packHere(move, "out"),
        over: () => run(chats.over(move)),
        drop: async () => {
          for (const name of ["in", "out", "copy"]) await fs.rm(hereFile(move, name), { recursive: true, force: true })
        },
      })

    /** What a chat here became. `out` is what goes home in the end; `copy` is made while it works on. */
    async function packHere(move: string, name: "out" | "copy") {
      const went = (await readJson<{ root: Session.ID; folder: string; parcel: MoveFolder.Parcel }>(
        hereFile(move, "went.json"),
      ))!
      const store = await fresh(hereFile(move, name))
      const parcel = await MoveFolder.packBack(went.folder, went.parcel, { store })
      return seal(store, {
        format: Handover.FORMAT,
        move,
        folder: went.folder,
        parcel,
        chats: await run(chats.pack(went.root)),
        timers: (await run(timers.carried(await family(went.root)))) as Document["timers"],
      })
    }

    /** What is new here, for the computer it came from, in case this server ends one day without a word. */
    async function copyHere(move: string, round: number, seen: string | undefined) {
      const journal = await readJson<Handover.FarJournal>(hereFile(move, "journal.json"))
      if (journal?.step !== "running" || journal.round !== round)
        throw new Handover.RefusedError(journal?.step ?? "unknown")
      const { root, folder } = (await readJson<{ root: Session.ID; folder: string }>(hereFile(move, "went.json")))!
      const ids = await family(root)
      const infos = await Promise.all(ids.map((id) => run(sessions.get(id))))
      const { automations } = await run(timers.carried(ids))
      const now = [
        ...infos.map((info) => DateTime.toEpochMillis(info.time.updated)),
        ...automations.map((timer) => timer.time_updated),
        // A program that works on after the chat's last word.
        await MoveFolder.sign(folder),
      ].join(" ")
      if (now === seen) return { same: true }
      return { seen: now, load: await packHere(move, "copy") }
    }

    /** Whether any chat here works in this folder or below it. */
    async function worksIn(folder: string) {
      const names = [folder, await fs.realpath(folder)]
      const inside = (directory: string) => names.some((name) => MoveFolder.below(directory, name))
      for (let next: { readonly cursor?: Session.ListCursor } = {}; ; ) {
        const { data, cursor } = await run(sessions.list(next))
        if (data.some(({ location }) => inside(location.directory))) return true
        if (!cursor.next || data.length === 0) return false
        next = { cursor: cursor.next }
      }
    }

    /** An old copy goes, with its folder and its timers, unless another chat works in that folder. */
    async function forgetHere(move: string) {
      const journal = await readJson<Handover.FarJournal>(hereFile(move, "journal.json"))
      if (!journal) return
      if (journal.step !== "returned" && journal.step !== "gave-up") throw new Handover.RefusedError(journal.step)
      const went = await readJson<{ root: Session.ID }>(hereFile(move, "went.json"))
      const placed = await readJson<Placed>(hereFile(move, "placed.json"))
      if (went)
        await run(
          sessions.remove(went.root, { move }).pipe(Effect.catchTag("Session.NotFoundError", () => Effect.void)),
        )
      const folder = placed && existsSync(placed.folder) ? placed.folder : undefined
      if (folder) {
        const project = await projectOf(folder)
        await run(timers.place({ automations: [], runs: [] }, { move, projectID: project.id, directory: (was) => was }))
        if (!(await worksIn(folder))) await fs.rm(folder, { recursive: true, force: true })
      }
      await fs.rm(path.dirname(hereFile(move, "journal.json")), { recursive: true, force: true })
    }

    /** A folder of its own beside the server's other work. */
    async function freeFolder(was: string) {
      const name = was.split(/[\\/]/).findLast(Boolean) ?? "work"
      const plain = name.replace(/[^\p{L}\p{N}._ -]/gu, "").replace(/^[. ]+/, "") || "work"
      const workspace = path.join(global.home, "workspace")
      for (let count = 1; ; count++) {
        const folder = path.join(workspace, count > 1 ? `${plain}-${count}` : plain)
        if (!existsSync(folder)) return folder
      }
    }

    /** Holds a chat, its helpers and timers. What works still is answered instead, and then nothing is held for long. */
    async function hold(root: Session.ID, away: { move: string; to: string }) {
      const before = await run(chats.busy(root))
      if (before.length > 0) return before
      const ids = await run(chats.hold(root, away))
      const { busy } = await run(timers.hold(ids, away.move))
      return [...(await run(chats.busy(root))), ...(busy.length > 0 ? ["timer"] : [])]
    }

    const inOrder = queue()
    const working = new Map<string, Promise<{ status: number; body: unknown }>>()
    const steps = new Set(["offer", "check", "go", "giveUp", "back", "done", "stop", "copy", "forget"])
    const Asked = Schema.Struct({
      move: Schema.String.check(Schema.isPattern(MOVE)),
      round: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      load: Schema.optional(Schema.Struct({ pieces: Schema.Array(MoveFolder.Piece), body: Body })),
      seen: Schema.optional(Schema.String),
    })
    const asked = Schema.decodeUnknownSync(Asked)

    const answer = async (step: string, input: unknown): Promise<{ status: number; body: unknown }> => {
      if (!takesIn()) return { status: 403, body: { error: "not_a_server" } }
      if (step === "hello") return { status: 200, body: { format: Handover.FORMAT, git: await MoveFolder.hasGit() } }
      if (!steps.has(step)) return { status: 404, body: { error: "unknown_step" } }
      let question: typeof Asked.Type
      try {
        question = asked(input)
      } catch {
        return { status: 400, body: { error: "invalid_request" } }
      }
      const key = `${question.move} ${question.round} ${step}`
      const act =
        working.get(key) ??
        inOrder(question.move, async () => {
          if (step === "copy")
            return { status: 200, body: await copyHere(question.move, question.round, question.seen) }
          if (step === "forget") {
            await forgetHere(question.move)
            return { status: 200, body: {} }
          }
          const call = far(question.move)[step as "offer"] as (input: unknown) => Promise<unknown>
          return { status: 200, body: await call(question) }
        })
          .catch((error: unknown) => {
            const refused = (step: string) => ({ status: 409, body: { error: "refused", step } })
            if (error instanceof Handover.RefusedError) return refused(error.step)
            // Only a deletion that was heard is one. Not found alone may be another database, and is asked again.
            if (error instanceof Session.NotFoundError && existsSync(hereFile(question.move, "deleted")))
              return refused("deleted there")
            const message = error instanceof Session.NotFoundError ? "The server can't find this chat now" : said(error)
            return { status: 500, body: { error: "failed", message } }
          })
          .finally(() => working.delete(key))
      working.set(key, act)
      // The line gives an answer a minute to begin. A large folder takes longer, so it is asked for again.
      return Promise.race([
        act,
        new Promise<{ status: number; body: unknown }>((resolve) =>
          setTimeout(() => resolve({ status: 202, body: { wait: true } }), 15_000).unref?.(),
        ),
      ])
    }

    const listed = async (move: string, sha256: string) => {
      if (!takesIn() || !MOVE.test(move)) return undefined
      const journal = await readJson<Handover.FarJournal>(hereFile(move, "journal.json"))
      return journal?.load?.pieces.find((piece) => piece.sha256 === sha256)
    }
    /** What lies in `out` and `copy` was made here to be fetched, under names that are checksums. */
    const fetchable = (move: string, sha256: string) =>
      takesIn() && MOVE.test(move) && /^[0-9a-f]{64}$/.test(sha256) ? { sha256, size: 0, offset: 0 } : undefined

    // ---- This computer's end ----

    const awayDir = (sessionID: Session.ID) => {
      // It becomes a folder's name.
      if (!/^ses_[A-Za-z0-9]+$/.test(sessionID)) throw new Final("This is no chat")
      return path.join(base, "away", sessionID)
    }
    const awayFile = (sessionID: Session.ID, name: string) => path.join(awayDir(sessionID), name)
    const live = new Map<
      Session.ID,
      { busy?: readonly string[]; error?: string; stopped?: boolean; bytes?: Moved["bytes"] }
    >()
    const readMeta = (sessionID: Session.ID) => readJson<Meta>(awayFile(sessionID, "meta.json"))

    /** The folder that travels: the whole project when it has Git, else the folder the chat works in. */
    const folderOf = async (sessionID: Session.ID) => {
      const session = await run(sessions.get(sessionID))
      if (session.parentID) throw new Final("Start with the chat this helper belongs to")
      const project = await projectOf(session.location.directory)
      const folder = await fs.realpath(project.vcs ? project.directory : session.location.directory)
      const home = await fs.realpath(global.home)
      if (!path.relative(folder, home).startsWith(".."))
        throw new Final("This chat works in your whole home folder. Move it to a folder of its own first.")
      return folder
    }

    const speak = (machine: Machine, off?: AbortSignal) => {
      const ask = async (method: string, name: string, body?: Uint8Array | string) => {
        off?.throwIfAborted()
        let stop = () => {}
        const called = new Promise<never>((_, reject) => (stop = () => reject(off?.reason)))
        off?.addEventListener("abort", stop, { once: true })
        const sent = line({
          id: machine.id,
          method,
          path: `${ROUTE}${name}`,
          headers: new Headers({
            "content-type": typeof body === "string" ? "application/json" : "application/octet-stream",
          }),
          body: body === undefined ? null : new Response(body as string).body,
          signal: AbortSignal.any([closing.signal, AbortSignal.timeout(300_000), ...(off ? [off] : [])]),
        })
        const response = await Promise.race([sent, called]).finally(() => off?.removeEventListener("abort", stop))
        if (!response) throw new Final("Sign in to your RHOBEAR account first")
        if (response.ok) return response
        const why = (await response.json().catch(() => undefined)) as {
          error?: string
          step?: string
          message?: string
        }
        if (why?.step === "deleted there") throw new Final(`This chat was deleted on ${machine.name}`)
        if (why?.error === "machine_not_found") throw new Gone(`${machine.name} is not in your account any more`)
        if (response.status === 409 && why?.step) throw new Handover.RefusedError(why.step as Handover.FarStep)
        if (response.status === 403 && why?.error === "not_a_server")
          throw new Final(`${machine.name} is not an always-on server`)
        // Its engine or the relay does not know these calls yet.
        if (response.status === 403 || response.status === 404)
          throw new Final("This server needs a newer OpenRho first")
        if (why?.message) throw new Told(why.message)
        throw new Error(`${machine.name} does not answer (${response.status})`)
      }
      const call = async <A>(step: string, input: unknown): Promise<A> => {
        for (;;) {
          const response = await ask("POST", `/${step}`, JSON.stringify(input))
          const body = (await response.json()) as A
          if (response.status !== 202) return body
          await new Promise((resolve) => setTimeout(resolve, 1_000))
        }
      }
      return {
        send: (move: string, piece: MoveFolder.Piece, bytes: Uint8Array) =>
          ask("PUT", `/${move}/piece/${piece.sha256}`, bytes),
        fetch: async (move: string, piece: MoveFolder.Piece) =>
          new Uint8Array(await (await ask("GET", `/${move}/piece/${piece.sha256}`)).arrayBuffer()),
        far: {
          hello: () => call("hello", {}),
          offer: (input) => call("offer", input),
          check: (input) => call("check", input),
          go: (input) => call("go", input),
          giveUp: (input) => call("giveUp", input),
          back: (input) => call("back", input),
          done: (input) => call("done", input),
          stop: (input) => call("stop", input),
        } satisfies Handover.Far,
        forget: (input: { move: string; round: number }) => call("forget", input),
        copy: (input: { move: string; round: number; seen?: string }) =>
          call<{ same: true } | { seen: string; load: Handover.Load }>("copy", input),
      }
    }

    const servers = async (): Promise<readonly Server[] | null> => {
      const [known, rented] = await Promise.all([account.computers(), account.servers().catch(() => null)])
      if (!known) return null
      const found = await Promise.all(
        known.computers.map(async (computer): Promise<readonly Server[]> => {
          const own = rented?.servers.find((server) => ownName(server) === computer.name)
          const server = {
            id: computer.id,
            name: own?.name ?? computer.name,
            ...(own?.nextBillAt && { nextBillAt: own.nextBillAt }),
            ...(own?.endsAt && { endsAt: own.endsAt }),
          }
          // One that is off cannot be asked; the account's list of rented servers still names it.
          if (!computer.online) return own ? [{ ...server, state: "offline" }] : []
          try {
            const { format } = await speak(server).far.hello()
            return [{ ...server, state: format === Handover.FORMAT ? "ready" : "old" }]
          } catch (error) {
            // A person's own PC says no by itself, and an older one does not know the question.
            return own ? [{ ...server, state: error instanceof Final ? "old" : "offline" }] : []
          }
        }),
      )
      return found.flat()
    }

    const near = async (sessionID: Session.ID, off?: AbortSignal) => {
      const meta = await readMeta(sessionID)
      if (!meta) throw new Final("This chat did not go anywhere")
      const { machine } = meta
      const file = (name: string) => awayFile(sessionID, name)
      const journal = await readJson<Handover.HomeJournal>(file("journal.json"))
      const move = journal?.move ?? `mov_${randomBytes(16).toString("hex")}`
      const talk = speak(machine, off)
      const sum = (pieces: readonly MoveFolder.Piece[]) => pieces.reduce((all, piece) => all + piece.size, 0)
      const count = (load: Handover.Load, missing: readonly MoveFolder.Piece[]) => {
        live.set(sessionID, { bytes: { done: sum(load.pieces) - sum(missing), all: sum(load.pieces) } })
      }
      const counted = (piece: MoveFolder.Piece) => {
        const bytes = live.get(sessionID)?.bytes
        if (bytes) live.set(sessionID, { bytes: { ...bytes, done: bytes.done + piece.size } })
      }
      return Handover.home(
        {
          read: () => readJson(file("journal.json")),
          save: (next) => saveJson(file("journal.json"), next),
          busy: () => run(chats.busy(sessionID)),
          hold: () => hold(sessionID, { move, to: machine.name }),
          async release() {
            await run(chats.release(move))
            await run(timers.release(move))
          },
          async pack() {
            const folder = await folderOf(sessionID)
            const store = await fresh(file("out"))
            const parcel = await MoveFolder.pack(folder, await MoveFolder.look(folder), {
              move,
              store,
              keys: meta.keys,
              ...(off && { off }),
            })
            const { store: _, ...travels } = parcel
            const ids = await family(sessionID)
            const read: Document = {
              format: Handover.FORMAT,
              move,
              folder,
              parcel: travels,
              chats: await run(chats.pack(sessionID)),
              timers: (await run(timers.hold(ids, move))).carried as Document["timers"],
            }
            await saveJson(file("went.json"), { folder, parcel: travels, timers: read.timers })
            return seal(store, read)
          },
          async send(piece) {
            await talk.send(move, piece, await MoveFolder.piece({ store: file("out") }, piece))
            counted(piece)
          },
          async fetch(load) {
            await fs.mkdir(file("in"), { recursive: true, mode: 0o700 })
            const missing = await MoveFolder.missing(file("in"), load)
            count(load, missing)
            for (const piece of missing) {
              await MoveFolder.keep(file("in"), piece, await talk.fetch(move, piece))
              counted(piece)
            }
          },
          take: (load) => take(load, "in"),
          async takeLast() {
            const last = await readJson<Last>(file("last.json"))
            const journal = (await readJson<Handover.HomeJournal>(file("journal.json")))!
            // The person asked for a way out, so nothing here stops it. The chat goes on as it left, and they hear why.
            const lost = (why: string) => saveJson(file("brought.json"), { ...NOTHING, lost: why })
            if (last?.round !== journal.round) return lost(`Nothing was fetched from ${machine.name} yet`)
            // Put aside before, and cut right after.
            if (!existsSync(file("last"))) return
            // Whatever the reason: there is nobody left to ask, and the person must get their chat back.
            try {
              await take(last.load, "last")
            } catch (error) {
              await lost(said(error))
              // Nobody else has it any more, so it is not thrown away.
              await fs.mkdir(file(`kept-${journal.round}`), { recursive: true, mode: 0o700 })
              await fs.rename(file("last"), path.join(file(`kept-${journal.round}`), "last"))
              return
            }
            // It worked on there after this copy, and could not make a newer one.
            const brought = await readJson<MoveFolder.Brought>(file("brought.json"))
            if (last.failed && brought && !brought.lost)
              await saveJson(file("brought.json"), { ...brought, lost: last.failed } satisfies MoveFolder.Brought)
          },
        },
        {
          ...talk.far,
          async hello() {
            const answer = await talk.far.hello()
            if (answer.git === false && existsSync(path.join(await folderOf(sessionID), ".git")))
              throw new Final("This server has no Git, and the chat's folder needs it. Install Git there first.")
            return answer
          },
          async stop() {
            // Another server is not kept waiting for one that may never be back.
            await letGo(sessionID, off, machine)
            return { step: "returned" }
          },
          async offer(input) {
            // Every server that ever got something of this chat, to be told should it be deleted one day.
            const been = (await readJson<readonly Left[]>(file("been.json"))) ?? []
            const now = { machine, move, round: input.round ?? 1 }
            await saveJson(file("been.json"), [...been.filter((item) => item.machine.id !== machine.id), now])
            const answer = await talk.far.offer(input)
            count(input.load, answer.missing)
            return answer
          },
        },
        move,
      )

      async function take(load: Handover.Load, from: "in" | "last") {
        const read = await document(file(from), load, { move })
        ownTimers(read)
        const went = (await readJson<{ folder: string; parcel: MoveFolder.Parcel; timers: Document["timers"] }>(
          file("went.json"),
        ))!
        const journal = (await readJson<Handover.HomeJournal>(file("journal.json")))!
        const kept = file(`kept-${journal.round}`)
        // The chats first: one that cannot come home leaves the folder as it is.
        const lost = await run(chats.fits(read.chats, { move, to: machine.name, root: sessionID })).then(
          () => undefined,
          (error: unknown) => {
            // There is no server left to try again with: what was made in the folder comes all the same.
            if (from === "last" && hopeless(error)) return said(error)
            throw error
          },
        )
        await fs.mkdir(kept, { recursive: true, mode: 0o700 })
        // Beside what is kept of the folder, not among it, and with what the person undid here.
        const before = file(`chats-${journal.round}.json`)
        if (!existsSync(before)) await saveJson(before, encodeChats(await run(chats.pack(sessionID, { whole: true }))))
        if (!existsSync(went.folder))
          throw new Final(
            `The folder of this chat is not at ${went.folder} any more. Put it back there and bring the chat back again.`,
          )
        const brought = await MoveFolder.bringBack(
          { ...read.parcel, store: file(from) },
          went.folder,
          { ...went.parcel, store: file("out") },
          { kept, from: machine.name },
        )
        if (lost) return saveJson(file("brought.json"), { ...brought, lost } satisfies MoveFolder.Brought)
        const [first, ...helpers] = read.chats
        let note = await readJson<{ round: number; id: SessionMessage.ID }>(file("note.json"))
        if (note?.round !== journal.round) {
          note = { round: journal.round, id: SessionMessage.ID.create() }
          await saveJson(file("note.json"), note)
        }
        const isBack = word(
          note.id,
          `This chat is back on the person's own computer. Its folder is ${went.folder} again.`,
        )
        await run(
          chats.take([{ ...first!, messages: [...first!.messages, isBack] }, ...helpers], {
            move,
            to: machine.name,
            root: sessionID,
            location: at(read.folder, went.folder),
          }),
        )
        const project = await projectOf(went.folder)
        const home = careful(read, went.timers, went.folder)
        await run(
          timers.place(home.timers as Automation.Carried, {
            move,
            projectID: project.id,
            directory: (was) => was,
          }),
        )
        await saveJson(file("brought.json"), { ...brought, paused: home.paused } satisfies MoveFolder.Brought)
      }
    }

    /** Tells every server that was given up that it is over. Throws for the one that is asked for, if it does not hear. */
    const letGo = async (sessionID: Session.ID, off?: AbortSignal, needed?: Machine) => {
      const file = awayFile(sessionID, "left.json")
      for (const left of (await readJson<readonly Left[]>(file)) ?? []) {
        try {
          const talk = speak(left.machine, off)
          await talk.far.stop({ move: left.move, round: left.round })
          if (left.forget) await talk.forget({ move: left.move, round: left.round })
        } catch (error) {
          if (!(error instanceof Gone)) {
            if (left.machine.id === needed?.id) throw error
            continue
          }
        }
        const others = ((await readJson<readonly Left[]>(file)) ?? []).filter((item) => !sameLeft(item, left))
        await saveJson(file, others)
        // The last trace of a chat that was deleted here.
        if (left.forget && others.length === 0) await fs.rm(awayDir(sessionID), { recursive: true, force: true })
      }
    }

    const tellLeft = (sessionID: Session.ID) =>
      mine(sessionID, async () => {
        const off = attempts.begin(sessionID)
        if (off) await letGo(sessionID, off)
      })

    /** Fetches what is new at the server while it works on there, so that not all is lost should it end. */
    const copy = (sessionID: Session.ID) =>
      mine(sessionID, async () => {
        const off = attempts.begin(sessionID)
        if (!off) return
        const file = (name: string) => awayFile(sessionID, name)
        const [meta, journal, last] = await Promise.all([
          readMeta(sessionID),
          readJson<Handover.HomeJournal>(file("journal.json")),
          readJson<Last>(file("last.json")),
        ])
        if (!meta || journal?.step !== "there") return
        const { move, round } = journal
        const talk = speak(meta.machine, off)
        const answer = await talk
          .copy({ move, round, ...(last?.round === round && { seen: last.seen }) })
          .catch(async (error: unknown) => {
            if (last && error instanceof Told) await saveJson(file("last.json"), { ...last, failed: error.message })
            throw error
          })
        if ("same" in answer)
          return saveJson(file("last.json"), { ...last!, at: Date.now(), failed: undefined } satisfies Last)
        await fs.mkdir(file("last"), { recursive: true, mode: 0o700 })
        for (const piece of await MoveFolder.missing(file("last"), answer.load))
          await MoveFolder.keep(file("last"), piece, await talk.fetch(move, piece))
        await saveJson(file("last.json"), { round, ...answer, at: Date.now() } satisfies Last)
        // Only now the pieces of the copy before are of no use.
        const needed = new Set(answer.load.pieces.map((piece) => piece.sha256))
        for (const name of await fs.readdir(file("last")))
          if (!needed.has(name)) await fs.rm(path.join(file("last"), name))
      })

    /**
     * Timers as they come home. One that is what it was goes on. One that was made or changed there stands paused until
     * the person looks at it: here its words may run what they could not run there.
     */
    function careful(read: Document, went: Document["timers"], folder: string) {
      const before = new Map(went.automations.map((timer) => [timer.id, timer]))
      const paused: string[] = []
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
      const home: Document["timers"] = {
        ...read.timers,
        automations: read.timers.automations.map((timer) => {
          const old = before.get(timer.id)
          const directory = old?.directory ?? moved(timer.directory, read.folder, folder)
          const known = old?.status === "active" && same(old.action, timer.action) && same(old.trigger, timer.trigger)
          if (timer.status !== "active" || known) return { ...timer, directory }
          paused.push(timer.name)
          return { ...timer, directory, status: "paused" as const }
        }),
      }
      return { timers: home, paused }
    }

    const show = async (sessionID: Session.ID): Promise<Moved> => {
      const meta = await readMeta(sessionID)
      if (!meta) throw new Final("This chat did not go anywhere")
      const journal = await readJson<Handover.HomeJournal>(awayFile(sessionID, "journal.json"))
      const brought = await readJson<MoveFolder.Brought>(awayFile(sessionID, "brought.json"))
      const step = journal?.step ?? "home"
      const last = step === "home" ? undefined : await readJson<Last>(awayFile(sessionID, "last.json"))
      return {
        sessionID,
        step,
        machine: meta.machine,
        ...(meta.want && { want: meta.want }),
        ...live.get(sessionID),
        ...(last?.round === journal?.round && last && { copied: last.at }),
        ...(step === "home" && brought && { brought }),
      }
    }

    /** At home again: what was sent and fetched is no longer needed. What it replaced here stays, of the last time. */
    async function tidy(sessionID: Session.ID) {
      const file = (name: string) => awayFile(sessionID, name)
      const journal = await readJson<Handover.HomeJournal>(file("journal.json"))
      if (journal?.step !== "home") return
      for (const name of ["out", "in", "last", "last.json"]) await fs.rm(file(name), { recursive: true, force: true })
      const newest = [`kept-${journal.round}`, `chats-${journal.round}.json`]
      if (newest.some((name) => existsSync(file(name))))
        for (const name of await fs.readdir(awayDir(sessionID)))
          if (/^(?:kept|chats)-/.test(name) && !newest.includes(name))
            await fs.rm(file(name), { recursive: true, force: true })
      const went = await readJson<{ folder: string }>(file("went.json"))
      if (went) await MoveFolder.forget(went.folder, journal.move).catch(() => undefined)
    }

    /** Notes the server as one that is to be told, once it can be reached, that this chat went on without it. */
    async function leave(sessionID: Session.ID, running = false) {
      const [meta, journal] = await Promise.all([
        readMeta(sessionID),
        readJson<Handover.HomeJournal>(awayFile(sessionID, "journal.json")),
      ])
      if (!meta || !journal || journal.step === "home" || (journal.step !== "held" && !running)) return
      const file = awayFile(sessionID, "left.json")
      const left = { machine: meta.machine, move: journal.move, round: journal.round }
      const others = ((await readJson<readonly Left[]>(file)) ?? []).filter((item) => !sameLeft(item, left))
      await saveJson(file, [...others, left])
    }

    const mine = queue()
    /** What is under way for a chat, so that a person who changes their mind does not wait for it to end. */
    const attempts = {
      now: new Map<Session.ID, AbortController>(),
      pressed: new Map<Session.ID, number>(),
      /** Nothing when the person pressed something else meanwhile: that comes first. */
      begin(sessionID: Session.ID) {
        if (this.pressed.get(sessionID)) return undefined
        const off = new AbortController()
        this.now.set(sessionID, off)
        return off.signal
      },
      async instead<A>(sessionID: Session.ID, act: () => Promise<A>) {
        this.pressed.set(sessionID, (this.pressed.get(sessionID) ?? 0) + 1)
        this.now.get(sessionID)?.abort(new Error("The person chose something else"))
        return act().finally(() => this.pressed.set(sessionID, this.pressed.get(sessionID)! - 1))
      },
    }
    /** The chats that are driven, and what ends the pause before the next try. */
    const driven = new Map<Session.ID, () => void>()
    /** Works on what the person asked for until it is done or cannot be, over breaks and restarts. */
    const drive = async (sessionID: Session.ID) => {
      const other = driven.get(sessionID)
      if (other) return other()
      let again = false
      let wake = () => void (again = true)
      driven.set(sessionID, () => wake())
      try {
        let since: number | undefined
        let reached: Handover.HomeStep | undefined
        for (let failed = 0; ; ) {
          const wait = await mine(sessionID, async () => {
            if (closing.signal.aborted) return undefined
            const meta = await readMeta(sessionID)
            if (!meta?.want) return undefined
            const off = attempts.begin(sessionID)
            if (!off) return 50
            try {
              if (meta.want === "back") await leave(sessionID)
              const handover = await near(sessionID, off)
              const state = await handover[meta.want]()
              since = undefined
              if (state.busy) {
                live.set(sessionID, { busy: state.busy })
                return 3_000
              }
              live.delete(sessionID)
              await saveJson(awayFile(sessionID, "meta.json"), { ...meta, want: undefined })
              await tidy(sessionID)
              return undefined
            } catch (error) {
              if (closing.signal.aborted) return undefined
              if (off.aborted) return 50
              const { step } = await (await near(sessionID)).look()
              // One step further since the last try: the line is not dead.
              if (step !== reached) {
                failed = 0
                since = undefined
              }
              reached = step
              since ??= Date.now()
              const stopped = hopeless(error) || (step === "held" && Date.now() - since > PATIENCE)
              // Not handed over yet, so this computer may decide alone: the chat is not left standing still.
              if (stopped && step === "held") await (await near(sessionID)).giveUp()
              live.set(sessionID, { ...live.get(sessionID), busy: undefined, error: said(error), stopped })
              if (!stopped) return Math.min(30_000, 1_000 * ++failed)
              await saveJson(awayFile(sessionID, "meta.json"), { ...meta, want: undefined })
              return undefined
            }
          })
          // Asked anew in the very moment it was done.
          if (wait === undefined && !again) return
          if (again || wait === undefined) {
            again = false
            continue
          }
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, wait)
            timer.unref?.()
            wake = () => {
              clearTimeout(timer)
              resolve()
            }
            closing.signal.addEventListener("abort", () => resolve(), { once: true })
          })
          wake = () => void (again = true)
        }
      } finally {
        driven.delete(sessionID)
      }
    }
    const begin = (sessionID: Session.ID) =>
      Effect.promise(() => drive(sessionID)).pipe(Effect.forkIn(scope), Effect.andThen(watchAway))

    const attempt = <A>(act: () => Promise<A>) =>
      Effect.tryPromise({ try: act, catch: (error) => new MoveError({ message: said(error) }) })
    const want = (sessionID: Session.ID, next: Partial<Meta>) =>
      mine(sessionID, async () => {
        const meta = await readMeta(sessionID)
        if (!meta && !next.machine) throw new Final("This chat did not go anywhere")
        live.delete(sessionID)
        await saveJson(awayFile(sessionID, "meta.json"), { keys: [], ...meta, ...next })
      })
    const once = (sessionID: Session.ID, act: (handover: Awaited<ReturnType<typeof near>>) => Promise<unknown>) =>
      attempt(async () => {
        // First, so that nothing begins again behind it.
        await attempts.instead(sessionID, async () => {
          await want(sessionID, { want: undefined })
          await mine(sessionID, async () => {
            // A line that hangs does not keep the person waiting: what is left to ask is asked again behind it.
            await act(await near(sessionID, AbortSignal.timeout(15_000)))
            await tidy(sessionID)
          })
        })
        return show(sessionID)
      })

    yield* Effect.addFinalizer(() =>
      Effect.promise(async () => {
        closing.abort()
        await Promise.allSettled([mine.idle(), inOrder.idle()])
      }),
    )

    const names = async (dir: string) => fs.readdir(path.join(base, dir)).catch(() => [])
    const sessionIDs = async () => (await names("away")).map((name) => Session.ID.make(name))
    /**
     * Only a chat that is not there is deleted. One that cannot be read right now (a lock, a row that does not decode,
     * a database that is closing) rejects here, and nothing of it is touched.
     */
    const gone = (sessionID: Session.ID) =>
      run(
        sessions.get(sessionID).pipe(
          Effect.as(false),
          Effect.catchTag("Session.NotFoundError", () => Effect.succeed(true)),
        ),
      )
    /**
     * An engine can stand on this folder with another database: a program on our SDK keeps its chats in memory, a
     * preview has its own. A chat that is not in this one is not ours to drive, and what a deleted one left is told on.
     */
    const ours = async () => {
      const found: Session.ID[] = []
      for (const sessionID of await sessionIDs())
        if (!existsSync(awayFile(sessionID, "meta.json")) || !(await gone(sessionID).catch(() => false)))
          found.push(sessionID)
      return found
    }

    // After a restart: a move goes on where it was, and what runs here or there runs again.
    yield* Effect.promise(async () => {
      for (const sessionID of await ours()) {
        const journal = await readJson<Handover.HomeJournal>(awayFile(sessionID, "journal.json"))
        if (journal?.step === "home") {
          await run(chats.release(journal.move))
          await run(timers.release(journal.move))
        }
        const meta = await readMeta(sessionID)
        // Between here and there with nobody who drives it: it comes home.
        if (meta && !meta.want && (journal?.step === "handed" || journal?.step === "returning"))
          await saveJson(awayFile(sessionID, "meta.json"), { ...meta, want: "back" })
        if ((await readMeta(sessionID))?.want) void drive(sessionID)
        // Given up, and cut before it was done.
        else if (journal?.step === "held")
          await mine(sessionID, async () => {
            await leave(sessionID)
            await (await near(sessionID)).giveUp()
          })
      }
      if (!takesIn()) return
      for (const move of await names("here")) {
        const journal = await readJson<Handover.FarJournal>(hereFile(move, "journal.json"))
        if (journal?.step === "running") await far(move).go(journal)
      }
    }).pipe(
      Effect.catchCause((cause) => Effect.logError("A move could not go on after the restart", cause)),
      Effect.forkIn(scope),
    )

    const each = (act: (sessionID: Session.ID) => Promise<unknown>) =>
      Effect.promise(async () => {
        for (const sessionID of await ours()) await act(sessionID).catch(() => undefined)
      })
    /** Whether a server that was given up has not heard it yet, so that two may run. */
    const anyoneLeft = Effect.promise(async () => {
      for (const sessionID of await ours())
        if ((await readJson<readonly Left[]>(awayFile(sessionID, "left.json")))?.length) return true
      return false
    })
    const anythingAway = Effect.promise(async () => {
      for (const sessionID of await ours()) {
        const journal = await readJson<Handover.HomeJournal>(awayFile(sessionID, "journal.json"))
        if ((journal && journal.step !== "home") || (await readMeta(sessionID))?.want) return true
        if ((await readJson<readonly Left[]>(awayFile(sessionID, "left.json")))?.length) return true
      }
      return false
    })
    let watching = false
    let anew = false
    const woken = yield* Latch.make()
    /** Goes round only while something is away, so an engine with nothing to do can rest. */
    const watchAway: Effect.Effect<void> = Effect.suspend(() => {
      anew = true
      if (watching) return Effect.asVoid(woken.open)
      watching = true
      return Effect.gen(function* () {
        let copied = 0
        let asked = 0
        while (anew || (yield* anythingAway)) {
          if (anew) asked = 0
          anew = false
          yield* woken.close
          yield* each(tellLeft)
          if (Date.now() - copied >= COPY_EVERY) {
            yield* each(copy)
            copied = Date.now()
          }
          if (anew || !(yield* anythingAway)) continue
          const wait = Math.max(0, copied + COPY_EVERY - Date.now())
          const tell = (yield* anyoneLeft) ? Math.min(TELL_AT_LEAST, TELL_FIRST * 2 ** asked++) : wait
          yield* Effect.race(Effect.sleep(Math.min(wait, tell)), woken.await)
        }
        watching = false
        if (anew) yield* watchAway
      }).pipe(Effect.forkIn(scope), Effect.asVoid)
    })
    yield* watchAway
    /** At once, also while the watch is busy fetching. */
    const letGoSoon = Effect.andThen(each(tellLeft).pipe(Effect.forkIn(scope)), watchAway)

    /** Deleted here: what was kept of it goes at once, and its old copies on servers when they can be reached. */
    const forget = (sessionID: Session.ID) =>
      attempts.instead(sessionID, () =>
        mine(sessionID, async () => {
          const file = (name: string) => awayFile(sessionID, name)
          // Asked again where nothing else moves it.
          if (!(await gone(sessionID))) return fs.rm(file("deleted"), { force: true })
          // Without the first it was cut after they were noted for the servers.
          const been =
            (await readJson<readonly Left[]>(file("been.json"))) ??
            ((await readJson<readonly Left[]>(file("left.json"))) ?? []).filter((left) => left.forget)
          live.delete(sessionID)
          if (been.length === 0) return fs.rm(awayDir(sessionID), { recursive: true, force: true })
          // What the servers have to be told is written before the rest goes: a cut in between forgets no copy.
          await saveJson(
            file("left.json"),
            been.map((left) => ({ ...left, forget: true })),
          )
          for (const name of await fs.readdir(awayDir(sessionID)))
            if (name !== "left.json" && name !== "deleted") await fs.rm(file(name), { recursive: true, force: true })
          await fs.rm(file("deleted"), { force: true })
        }),
      )
    /**
     * After a deletion was heard (`only`), and at the start for those that were noted and not finished. That a chat is
     * not in this database is never enough by itself: it may be in the one this folder belongs to. A stop in the moment
     * between the deletion and its note leaves an old copy, and nothing is lost.
     */
    const cleanUp = async (only?: Session.ID) => {
      /** One chat that cannot be read holds up no other. */
      const unread = (error: unknown) =>
        run(Effect.logWarning("Whether a chat was deleted could not be read, so nothing of it is touched", error))
      for (const sessionID of only ? [only] : await sessionIDs())
        await (async () => {
          if (!existsSync(awayFile(sessionID, only ? "meta.json" : "deleted")) || !(await gone(sessionID))) return
          // While it is away this computer refuses to delete it, so what was deleted now is a copy in another database.
          const journal = await readJson<Handover.HomeJournal>(awayFile(sessionID, "journal.json"))
          if (only && journal && journal.step !== "home") return
          await saveJson(awayFile(sessionID, "deleted"), true)
          await forget(sessionID)
        })().catch(unread)
      for (const move of takesIn() ? await names("here") : [])
        await inOrder(move, async () => {
          const went = await readJson<{ root: Session.ID }>(hereFile(move, "went.json"))
          if (!went || (only ? went.root !== only : !existsSync(hereFile(move, "deleted")))) return
          if (!(await gone(went.root))) return
          await saveJson(hereFile(move, "deleted"), true)
          // One that was deleted while it worked here is told to the computer it came from, when that asks.
          await forgetHere(move)
        }).catch((error: unknown) => (error instanceof Handover.RefusedError ? undefined : unread(error)))
    }
    // Deleted, and cut before what it left was cleaned up.
    yield* Effect.promise(() => cleanUp()).pipe(
      Effect.andThen(letGoSoon),
      Effect.catchCause((cause) => Effect.logWarning("What a deleted chat left was not cleaned up", cause)),
      Effect.forkIn(scope),
    )
    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach(({ data: { sessionID } }) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => cleanUp(sessionID))
          yield* letGoSoon
        }).pipe(Effect.catchCause((cause) => Effect.logWarning("What a deleted chat left was not cleaned up", cause))),
      ),
      Effect.forkIn(scope, { startImmediately: true }),
    )

    return Service.of({
      list: Effect.promise(async () => {
        const all = await Promise.all((await sessionIDs()).map(async (id) => ((await readMeta(id)) ? show(id) : [])))
        return all.flat()
      }),
      servers: attempt(servers),
      look: (sessionID) =>
        attempt(async () => {
          const folder = await folderOf(sessionID)
          const looked = await MoveFolder.look(folder)
          const ids = await family(sessionID)
          const all = await run(timers.list().pipe(Effect.orElseSucceed(() => [])))
          return {
            folder,
            files: looked.files.length - looked.keys.length,
            bytes: looked.bytes,
            keys: looked.keys,
            left: looked.left,
            helpers: ids.length - 1,
            timers: all
              .filter((timer) => timer.sessionID && ids.includes(timer.sessionID))
              .map((timer) => ({ name: timer.name, command: timer.action.type === "shell" })),
            busy: await run(chats.busy(sessionID)),
          }
        }),
      go: (input) =>
        attempt(async () => {
          await folderOf(input.sessionID)
          const step = (await readJson<Handover.HomeJournal>(awayFile(input.sessionID, "journal.json")))?.step ?? "home"
          // What came the last time was told. This is another move.
          if (step === "home") await fs.rm(awayFile(input.sessionID, "brought.json"), { force: true })
          const machine = step === "home" ? { machine: input.machine, keys: input.keys ?? [] } : {}
          await want(input.sessionID, { ...machine, want: "go" })
          return show(input.sessionID)
        }).pipe(Effect.tap(() => begin(input.sessionID))),
      back: (sessionID) =>
        attempt(async () => {
          await attempts.instead(sessionID, () => want(sessionID, { want: "back" }))
          return show(sessionID)
        }).pipe(Effect.tap(() => begin(sessionID))),
      giveUp: (sessionID) =>
        once(sessionID, async (handover) => {
          await leave(sessionID)
          const state = await handover.giveUp().catch(async (error: unknown) => {
            const now = await handover.look()
            if (now.step !== "handed") throw error
            return now
          })
          // It may work there already, or is on its way back: it comes home with what it did there, when that can be asked.
          if (state.step === "handed" || state.step === "returning")
            await saveJson(awayFile(sessionID, "meta.json"), { ...(await readMeta(sessionID)), want: "back" })
        }).pipe(
          Effect.tap(() => letGoSoon),
          Effect.tap(() => begin(sessionID)),
        ),
      copy: (sessionID) =>
        attempt(async () => {
          await tellLeft(sessionID)
          await copy(sessionID)
          return show(sessionID)
        }),
      runHere: (sessionID) =>
        once(sessionID, async (handover) => {
          await leave(sessionID, true)
          await handover.runHere({ serverIsGone: true })
        }).pipe(Effect.tap(() => letGoSoon)),
      takesIn,
      answer: (step, input) => Effect.promise(() => answer(step, input)),
      keepPiece: (move, sha256, bytes) =>
        Effect.promise(async () => {
          const piece = await listed(move, sha256)
          if (!piece) return false
          return MoveFolder.keep(hereFile(move, "in"), piece, bytes).then(
            () => true,
            () => false,
          )
        }),
      readPiece: (move, sha256) =>
        Effect.promise(async () => {
          const piece = fetchable(move, sha256)
          if (!piece) return undefined
          const stores = ["out", "copy"].map((name) => hereFile(move, name))
          for (const store of stores) {
            const bytes = await MoveFolder.piece({ store }, piece).catch(() => undefined)
            if (bytes) return bytes
          }
          return undefined
        }),
    })
  }),
)

const sameLeft = (a: Left, b: Left) => a.machine.id === b.machine.id && a.move === b.move && a.round === b.round
/** What came home when nothing did. */
const NOTHING: MoveFolder.Brought = {
  beside: [],
  refused: [],
  unfit: [],
  branches: [],
  removed: [],
  replaced: 0,
  stayed: [],
  paused: [],
}
/** Asking again would bring the same answer. */
const hopeless = (error: unknown) =>
  error instanceof Final ||
  error instanceof Handover.RefusedError ||
  error instanceof MoveChats.RefusedError ||
  error instanceof SessionTransfer.MessageConflictError
const said = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Bus.node, Global.node, Session.node, MoveChats.node, Automation.node, Project.node],
})
