export * as FolderCopies from "./folder-copies.js"

/**
 * Old folder copies (worktrees) go by themselves. It looks once a day, one copy after the other, and a copy goes only
 * when no chat works in it or has it open, no automation or terminal runs in it, and `old-copies.ts` says yes to all the rest. A
 * question that cannot be answered keeps the copy. The check and the removal are this one function; it removes a copy
 * through `git worktree remove`, without `--force`, and never touches a project's own folder.
 */
import { ne } from "drizzle-orm"
import { Context, Effect, Layer, Option } from "effect"
import { realpath } from "node:fs/promises"
import path from "node:path"
import { MemoryDisk } from "@openrho/schema/memory-disk"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { AutomationTable } from "../automation/sql.js"
import { Database } from "../database/database.js"
import { PersistentPty } from "../persistent-pty.js"
import { ProjectTable } from "../project/sql.js"
import { SessionCwdStore } from "../session/cwd-store.js"
import { SessionTable } from "../session/sql.js"
import { Worktree } from "../worktree.js"
import { WorktreeTable } from "../worktree/sql.js"
import { MemoryDiskMeasure } from "./memory-disk-measure.js"
import { OldCopies } from "./old-copies.js"

/** A day: how often it looks. */
export const A_DAY = 24 * 60 * 60 * 1000

/** Whether a remote's address is on another computer. A test replaces it: its remote is a folder. */
export const OffComputer = Context.Reference<(url: string) => boolean>("@openrho/FolderCopies/OffComputer", {
  defaultValue: () => OldCopies.offThisComputer,
})

/** What the page says for each reason a copy stayed. */
const SAYS: Record<OldCopies.Why, MemoryDisk.StayReason> = {
  main: "shared",
  locked: "locked",
  changes: "changed",
  hidden: "changed",
  ignored: "keptFiles",
  "no-remote": "notOnRemote",
  unreachable: "noRemoteAnswer",
  commits: "notOnRemote",
  stash: "stash",
  chat: "open",
  recent: "recent",
  linked: "shared",
  unreadable: "unreadable",
}

const STATE = "memory-disk/copies.json"

export type StayReason = MemoryDisk.StayReason

type Verdict = { readonly go: true } | { readonly go: false; readonly reason: StayReason; readonly count?: number }

const GO: Verdict = { go: true }
const no = (reason: StayReason, count?: number): Verdict => ({ go: false, reason, ...(count ? { count } : {}) })

export interface Interface {
  /** The switch and what its last look did. */
  readonly read: () => Effect.Effect<MemoryDisk.Copies>
  /** Turns it on or off. Off is where it starts, and it stays off until a person turns it on. */
  readonly enable: (on: boolean) => Effect.Effect<MemoryDisk.Copies>
  /**
   * Clears every copy that answers yes to all of it. It looks at once when a person asks (`force`); otherwise at most
   * once a day. `inUse` names the folders a chat has open in this window, which the engine cannot see for itself; its
   * own terminals it reads here.
   */
  readonly sweep: (input: {
    readonly inUse: readonly string[]
    readonly force?: boolean
  }) => Effect.Effect<MemoryDisk.Copies>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/FolderCopies") {}

export const inside = (parent: string, child: string) => {
  const relative = path.relative(parent, child)

  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

/** A path as the disk knows it, so another name of the same folder counts as that folder. */
const actual = (target: string) => realpath(target).catch(() => target)

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const database = yield* Database.Service
    const worktrees = yield* Worktree.Service
    const offComputer = yield* OffComputer
    // The engine knows the terminals it runs; a caller without them still names the folders it has open.
    const terminals = Option.getOrUndefined(yield* Effect.serviceOption(PersistentPty.Service))
    const db = database.db
    const file = path.join(global.data, STATE)

    const read = Effect.fn("FolderCopies.read")(function* () {
      const value = yield* fs.readJson(file).pipe(Effect.orElseSucceed(() => undefined))
      const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {}
      return {
        enabled: record.enabled === true,
        ...(record.report && typeof record.report === "object" ? { report: record.report as MemoryDisk.CopyReport } : {}),
      } satisfies MemoryDisk.Copies
    })

    const write = (value: MemoryDisk.Copies) =>
      fs.writeWithDirs(file, `${JSON.stringify(value, null, 2)}\n`, 0o600).pipe(Effect.orElseSucceed(() => undefined))

    /** The chats and the automations that work in this folder or under it; nothing when they cannot be read. */
    const chatsIn = Effect.fnUntraced(function* (directory: string) {
      const rows = yield* db
        .select({
          directory: SessionTable.directory,
          metadata: SessionTable.metadata,
          busy: SessionTable.time_busy,
          idle: SessionTable.time_idle,
          archived: SessionTable.time_archived,
        })
        .from(SessionTable)
        .all()
        .pipe(Effect.orElseSucceed(() => undefined))
      // An automation outlives its chat, archived or deleted, and runs in its own folder; a paused one can go on.
      const automations = yield* db
        .select({ directory: AutomationTable.directory })
        .from(AutomationTable)
        .where(ne(AutomationTable.status, "done"))
        .all()
        .pipe(Effect.orElseSucceed(() => undefined))
      if (!rows || !automations) return undefined
      const automation = yield* Effect.promise(async () => {
        const root = await actual(directory)
        const paths = await Promise.all(automations.map((row) => actual(row.directory)))
        return paths.some((target) => inside(root, target))
      })
      // A chat that moved into the copy with `cd` keeps its working directory in its metadata. A chat opened through
      // a link to the copy is in it all the same.
      const here = yield* Effect.promise(async () => {
        const root = await actual(directory)
        const found = await Promise.all(
          rows.map(async (row) => {
            const cwd = SessionCwdStore.readStored(row.metadata).cwd
            const at = await actual(row.directory)
            const moved = cwd ? await actual(cwd.absolute) : undefined
            return inside(root, at) || (moved !== undefined && inside(root, moved)) ? row : undefined
          }),
        )
        return found.filter((row) => row !== undefined)
      })

      return {
        running: here.some((row) => row.busy !== null && (row.idle === null || row.busy > row.idle)),
        kept: here.filter((row) => row.archived === null).length,
        automation,
      }
    })

    /** The chats first, then everything git and the disk say (old-copies.ts). The first no keeps the copy. */
    const check = Effect.fnUntraced(function* (input: {
      directory: string
      project: string
      copies: readonly string[]
      inUse: readonly string[]
      now: number
    }) {
      const directory = input.directory
      const open = yield* Effect.promise(async () => {
        const root = await actual(directory)
        const paths = await Promise.all(input.inUse.map(actual))
        return paths.some((target) => inside(root, target) || inside(target, root))
      })
      if (open) return no("open")
      const chats = yield* chatsIn(directory)
      if (!chats) return no("unreadable")
      if (chats.running) return no("running")
      if (chats.automation) return no("automation")

      const rows = yield* db
        .select({ directory: WorktreeTable.directory })
        .from(WorktreeTable)
        .all()
        .pipe(Effect.orElseSucceed(() => undefined))
      if (!rows) return no("unreadable")
      const shared = yield* Effect.promise(async () => {
        const root = await actual(directory)
        const paths = await Promise.all(rows.map((row) => actual(row.directory)))
        return paths.some((target) => target !== root && inside(root, target))
      })
      if (shared) return no("shared")

      const verdict = yield* Effect.promise(() =>
        OldCopies.inspect({
          copy: directory,
          project: input.project,
          others: input.copies,
          chats: chats.kept,
          now: input.now,
          offComputer,
        }),
      )
      return verdict.go ? GO : no(SAYS[verdict.why], verdict.count)
    })

    const sweep: Interface["sweep"] = Effect.fn("FolderCopies.sweep")(function* (input) {
      const before = yield* read()
      if (!before.enabled) return before
      const now = Date.now()
      // A look a person asks for runs at once; the app's own look runs at most once a day.
      if (!input.force && before.report && now - before.report.at < A_DAY) return before

      const projects = yield* db
        .select({ id: ProjectTable.id, worktree: ProjectTable.worktree })
        .from(ProjectTable)
        .all()
        .pipe(Effect.orElseSucceed(() => []))
      // A terminal someone left in a copy is somebody working in it, as a chat is. Only one inside the copy counts: a
      // shell at the home folder or "/" is not working in every copy under it. Unanswered is `undefined`.
      const shellIn = (directory: string) =>
        terminals
          ? terminals.list().pipe(
              Effect.flatMap((all) =>
                Effect.promise(async () => {
                  const root = await actual(directory)
                  const running = all.filter((item) => item.status === "running")
                  const cwds = await Promise.all(running.map((item) => actual(item.cwd)))
                  return cwds.some((cwd) => inside(root, cwd))
                }),
              ),
              Effect.orElseSucceed(() => undefined),
            )
          : Effect.succeed(false)
      const went: { name: string; bytes: number }[] = []
      const stayed: { name: string; reason: StayReason; count?: number }[] = []
      // A folder someone opened as a project of its own is not a copy to clear, whichever project lists it, also when
      // it was opened through another name of the same folder.
      const projectFolders = new Set(
        yield* Effect.promise(() => Promise.all(projects.map((project) => actual(project.worktree)))),
      )

      const made = yield* Effect.promise(() => OldCopies.madeByOpenRho(global.data))

      for (const project of projects) {
        const list = yield* worktrees.list({ projectID: project.id }).pipe(Effect.orElseSucceed(() => []))
        for (const copy of list) {
          if (!copy.strategy) continue
          // A worktree the person made with git is theirs: it is not listed and never removed.
          if (!made(copy.directory)) continue
          const copyPath = yield* Effect.promise(() => actual(copy.directory))
          if (projectFolders.has(copyPath)) continue
          const name = path.basename(copy.directory)
          // A copy this look already removed is still in the list taken above; a folder that is gone links to nothing.
          const others = yield* Effect.filter(list, (other) => fs.existsSafe(other.directory))
          const shell = yield* shellIn(copy.directory)
          if (shell === undefined) {
            stayed.push({ name, reason: "unreadable" })
            continue
          }
          const verdict = yield* check({
            directory: copy.directory,
            project: project.worktree,
            copies: others.map((other) => other.directory),
            inUse: shell ? [...input.inUse, copy.directory] : input.inUse,
            now,
          })
          if (!verdict.go) {
            stayed.push({ name, reason: verdict.reason, ...(verdict.count ? { count: verdict.count } : {}) })
            continue
          }
          const measured = yield* Effect.promise(() => MemoryDiskMeasure.size(copy.directory))
          // The look took a while (a fetch, then the size); a chat or a terminal may have started in the copy since.
          const late = yield* chatsIn(copy.directory)
          const lateShell = yield* shellIn(copy.directory)
          if (!late || lateShell === undefined) {
            stayed.push({ name, reason: "unreadable" })
            continue
          }
          if (lateShell) {
            stayed.push({ name, reason: "open" })
            continue
          }
          if (late.running || late.kept) {
            stayed.push({ name, reason: late.running ? "running" : "open", ...(late.kept ? { count: late.kept } : {}) })
            continue
          }
          if (late.automation) {
            stayed.push({ name, reason: "automation" })
            continue
          }
          const removed = yield* worktrees.remove({ projectID: project.id, directory: copy.directory, force: false }).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          )
          if (!removed) {
            stayed.push({ name, reason: "inUse" })
            continue
          }
          went.push({ name, bytes: measured.bytes })
        }
      }

      // The switch may have been turned off while the sweep ran; its report must not turn it back on.
      const current = yield* read()
      const next: MemoryDisk.Copies = { enabled: current.enabled, report: { at: now, went, stayed } }
      yield* write(next)
      return next
    })

    return Service.of({
      read,
      enable: Effect.fn("FolderCopies.enable")(function* (on) {
        const current = yield* read()
        const next: MemoryDisk.Copies = { ...current, enabled: on }
        yield* write(next)
        return next
      }),
      sweep,
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Database.node, Global.node, FSUtil.node, PersistentPty.node, Worktree.node],
})
