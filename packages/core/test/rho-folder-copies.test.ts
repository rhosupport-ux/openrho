import { describe, expect } from "bun:test"
import { Context, Deferred, Effect, Fiber, Layer } from "effect"
import { and, eq } from "drizzle-orm"
import fs from "fs/promises"
import path from "path"
import { AbsolutePath } from "@openrho/core/schema"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Database } from "@openrho/core/database/database"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { Worktree } from "@openrho/core/worktree"
import { WorktreeTable } from "@openrho/core/worktree/sql"
import { SessionTable } from "@openrho/core/session/sql"
import { AutomationTable } from "@openrho/core/automation/sql"
import { SessionCwdStore } from "@openrho/core/session/cwd-store"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { Pty } from "@openrho/schema/pty"
import { Environment } from "@openrho/core/environment/index"
import { FolderCopies } from "@openrho/core/rho/folder-copies"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { AppProcess } from "@openrho/util/process"
import { initGit, git } from "./fixture/git"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const projectID = Project.ID.make("memory-disk-project")
const DAY = 24 * 60 * 60 * 1000

type Held = {
  /** Whether the next removal waits, so a test can act while the sweep is still running. */
  hold: boolean
  readonly entered: Deferred.Deferred<void>
  readonly release: Deferred.Deferred<void>
}

type Probe = {
  /** Runs as the copy is looked at, after the chats were read and before its size is taken. */
  onRemote?: () => void
  /** The terminal service is there and does not answer. */
  terminalsDown?: boolean
}

class Fixture extends Context.Service<Fixture, {
  root: string
  main: string
  copy: string
  held: Held
  probe: Probe
  terminals: PersistentPty.Info[]
}>()("MemoryDiskFixture") {}

const infrastructure = AppNodeBuilder.build(LayerNode.group([Project.node, Database.node]))

/** The copies' delete is `git worktree remove` without force, as the engine's is; only the row bookkeeping is here. */
const worktrees = (db: Database.Interface["db"], held: Held) =>
  Layer.succeed(
    Worktree.Service,
    Worktree.Service.of({
      list: ({ projectID }) =>
        db
          .select()
          .from(WorktreeTable)
          .where(eq(WorktreeTable.project_id, projectID))
          .all()
          .pipe(
            Effect.map((rows) =>
              rows.map((row) => ({ directory: row.directory, strategy: row.strategy ?? undefined })),
            ),
            Effect.orElseSucceed(() => []),
          ),
      create: () => Effect.die("not used"),
      refresh: () => Effect.void,
      remove: ({ projectID, directory, force }) =>
        Effect.gen(function* () {
          if (force) return yield* Effect.die("a copy is never forced away here")
          if (held.hold) {
            yield* Deferred.succeed(held.entered, undefined)
            yield* Deferred.await(held.release)
          }
          // As the engine does: git runs in the project's own checkout, never inside the copy it removes.
          const project = yield* db
            .select({ worktree: ProjectTable.worktree })
            .from(ProjectTable)
            .where(eq(ProjectTable.id, projectID))
            .get()
            .pipe(Effect.orElseSucceed(() => undefined))
          yield* Effect.promise(() => git(project?.worktree ?? path.dirname(directory), "worktree", "remove", directory))
          yield* db
            .delete(WorktreeTable)
            .where(and(eq(WorktreeTable.project_id, projectID), eq(WorktreeTable.directory, directory)))
            .run()
            .pipe(Effect.orDie)
        }),
    }),
  )

const it = testEffect(
  Layer.unwrap(
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const main = path.join(root.path, "main")
      // Where OpenRho makes its copies: under its own data folder.
      const copy = path.join(root.path, "data", "worktree", "one", "copy")
      yield* Effect.promise(() => makeRepo(root.path, main, copy))
      const database = yield* Database.Service
      const db = database.db
      yield* db
        .insert(ProjectTable)
        .values({ id: projectID, worktree: AbsolutePath.make(main), sandboxes: [], time_created: 1, time_updated: 1 })
        .run()
        .pipe(Effect.orDie)
      yield* db.insert(WorktreeTable).values({ project_id: projectID, directory: AbsolutePath.make(main) }).run().pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(copy), strategy: Worktree.StrategyID.make("git") })
        .run()
        .pipe(Effect.orDie)
      const held: Held = {
        hold: false,
        entered: yield* Deferred.make<void>(),
        release: yield* Deferred.make<void>(),
      }
      const probe: Probe = {}
      const terminals: PersistentPty.Info[] = []
      const folders = AppNodeBuilder.build(
        LayerNode.group([FolderCopies.node, FSUtil.node, Global.node, AppProcess.node]),
        [
          Database.node.replace(Layer.succeed(Database.Service, database)),
          Global.node.replace(Global.layerWith({ data: path.join(root.path, "data") })),
          Worktree.node.replace(worktrees(db, held)),
          PersistentPty.node.replace(
            Layer.mock(PersistentPty.Service, {
              onInput: () => () => {},
              list: () =>
                Effect.suspend(() =>
                  probe.terminalsDown
                    ? Effect.fail(new PersistentPty.UnavailableError({ message: "no answer" }))
                    : Effect.succeed(terminals),
                ),
              handoffPrepared: () => false,
            }),
          ),
        ],
      )
      // The test's remote is a folder on this disk; the app asks for one on another computer.
      const remote = Layer.succeed(FolderCopies.OffComputer, () => {
        probe.onRemote?.()
        return true
      })
      return Layer.mergeAll(
        Layer.succeed(Fixture, { root: root.path, main, copy, held, probe, terminals }),
        folders.pipe(Layer.provide(remote)),
      )
    }),
  ).pipe(Layer.provideMerge(infrastructure)),
)

/** A repository with a remote, and one copy of it made the way OpenRho makes them, written to over a week ago. */
async function makeRepo(root: string, main: string, copy: string) {
  const origin = path.join(root, "origin.git")
  await git(root, "init", "--bare", origin)
  await initGit(main)
  await fs.writeFile(path.join(main, "README.md"), "one\n")
  await git(main, "add", "README.md")
  await git(main, "commit", "-m", "one")
  await git(main, "branch", "-M", "main")
  await git(main, "remote", "add", "origin", origin)
  await git(main, "push", "-u", "origin", "main")
  await git(main, "worktree", "add", "--detach", copy, "HEAD")
  await age(copy)
}

/** Nobody wrote to it for eight days. */
async function age(directory: string) {
  const old = new Date(Date.now() - 8 * DAY)
  // git's own marks of a copy count as writes too (a commit, a switch, a stage).
  const link = await fs.readFile(path.join(directory, ".git"), "utf8").catch(() => undefined)
  const marks = link?.replace(/^gitdir:\s*/, "").trim()
  if (marks)
    for (const name of ["HEAD", "index", "logs/HEAD"]) await fs.utimes(path.join(marks, name), old, old).catch(() => {})
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (entry.name === ".git") continue
    const whole = path.join(directory, entry.name)
    if (entry.isDirectory()) await age(whole)
    else await fs.utimes(whole, old, old)
  }
}

/** A chat of this project that works in `directory`. */
const chat = (directory: string, extra: { time_archived?: number }) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(SessionTable)
      .values({
        id: "ses_idle" as never,
        project_id: projectID,
        slug: "idle",
        directory: AbsolutePath.make(directory),
        version: "2.6.0",
        time_created: 1,
        time_updated: 1,
        ...extra,
      })
      .run()
      .pipe(Effect.orDie)
  })

/** An automation of this project that runs in `directory`. */
const automation = (directory: string, status: "active" | "paused" | "done") =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(AutomationTable)
      .values({
        id: "aut_mail" as never,
        project_id: projectID,
        directory,
        name: "mail",
        trigger: {} as never,
        tz: "UTC",
        action: {} as never,
        status,
        time_created: 1,
        time_updated: 1,
      })
      .run()
      .pipe(Effect.orDie)
  })

const fixture = Effect.fnUntraced(function* () {
  return yield* Fixture
})

const sweep = (inUse: readonly string[] = [], force = false) =>
  Effect.gen(function* () {
    const service = yield* FolderCopies.Service
    yield* service.enable(true)
    return yield* service.sweep({ inUse, force })
  })

const exists = (target: string) =>
  Effect.promise(() =>
    fs.access(target).then(
      () => true,
      () => false,
    ),
  )

describe("old folder copies", () => {
  it.effect("a chat opened through a link to the copy keeps it", () =>
    Effect.gen(function* () {
      const { root, copy } = yield* fixture()
      const link = path.join(root, "my-link")
      yield* Effect.promise(() => fs.symlink(path.join(root, "data"), link))
      yield* chat(path.join(link, "worktree", "one", "copy"), {})
      yield* sweep()
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a look a person asks for runs at once, after today's look", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      // Today's own look, while a tab had the copy open.
      yield* sweep([copy])
      expect(yield* exists(copy)).toBe(true)
      // The tab is closed; the person presses Clear now.
      yield* sweep([], true)
      expect(yield* exists(copy)).toBe(false)
    }),
  )

  it.effect("a clean copy, on the remote, untouched for a week, goes", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const report = yield* sweep()
      expect(report.report?.went.map((item) => item.name)).toEqual(["copy"])
      expect(report.report?.stayed).toEqual([])
      expect(yield* exists(copy)).toBe(false)
    }),
  )

  it.effect("a change keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "README.md"), "two\n"))
      yield* Effect.promise(() => age(copy))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "changed", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a file nobody added keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "notes.txt"), "mine\n"))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "changed", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("an ignored file that does not come back, such as .env, keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, ".gitignore"), "node_modules\n.env\n"))
      yield* Effect.promise(() => fs.writeFile(path.join(copy, ".env"), "TOKEN=one\n"))
      yield* Effect.promise(() => git(copy, "add", ".gitignore"))
      yield* Effect.promise(() => git(copy, "commit", "-m", "ignore"))
      yield* Effect.promise(() => age(copy))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "keptFiles", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("an ignored file that rebuilds itself, such as node_modules, does not keep it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, ".gitignore"), "node_modules\n"))
      yield* Effect.promise(() => fs.mkdir(path.join(copy, "node_modules", "x"), { recursive: true }))
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "node_modules", "x", "index.js"), "one\n"))
      yield* Effect.promise(() => git(copy, "add", ".gitignore"))
      yield* Effect.promise(() => git(copy, "commit", "-m", "ignore"))
      yield* Effect.promise(() => git(copy, "push", "origin", "HEAD:refs/heads/ignored"))
      yield* Effect.promise(() => age(copy))
      const report = yield* sweep()
      expect(report.report?.went.map((item) => item.name)).toEqual(["copy"])
      expect(report.report?.stayed).toEqual([])
    }),
  )

  it.effect("a stash keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "README.md"), "stashed\n"))
      yield* Effect.promise(() => git(copy, "stash"))
      yield* Effect.promise(() => age(copy))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "stash", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a commit that is only on this computer keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "README.md"), "two\n"))
      yield* Effect.promise(() => git(copy, "commit", "-am", "two"))
      yield* Effect.promise(() => age(copy))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "notOnRemote", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a remote that does not answer keeps it", () =>
    Effect.gen(function* () {
      const { root, copy } = yield* fixture()
      yield* Effect.promise(() => fs.rm(path.join(root, "origin.git"), { recursive: true, force: true }))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "noRemoteAnswer" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a chat busy in it keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const { db } = yield* Database.Service
      yield* db
        .insert(SessionTable)
        .values({
          id: "ses_memory_disk" as never,
          project_id: projectID,
          slug: "memory-disk",
          directory: AbsolutePath.make(copy),
          version: "2.6.0",
          time_created: 1,
          time_updated: Date.now(),
          time_busy: Date.now(),
        })
        .run()
        .pipe(Effect.orDie)
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "running" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a chat that still belongs to it keeps it, also when it is idle", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* chat(copy, {})
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a chat whose working directory is the copy keeps it", () =>
    Effect.gen(function* () {
      const { main, copy } = yield* fixture()
      const { db } = yield* Database.Service
      yield* db
        .insert(SessionTable)
        .values({
          id: "ses_cwd" as never,
          project_id: projectID,
          slug: "cwd",
          directory: AbsolutePath.make(main),
          version: "2.6.0",
          time_created: 1,
          time_updated: 1,
          metadata: SessionCwdStore.writeStored(undefined, {
            absolute: AbsolutePath.make(copy),
            environment: { id: Environment.localID },
          }),
        })
        .run()
        .pipe(Effect.orDie)
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("an archived chat does not keep it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* chat(copy, { time_archived: 2 })
      const report = yield* sweep()
      expect(report.report?.went.map((item) => item.name)).toEqual(["copy"])
    }),
  )

  it.effect("an automation that still runs in it keeps it, though its chat is archived", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* chat(copy, { time_archived: 2 })
      yield* automation(path.join(copy, "src"), "active")
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "automation" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a paused automation keeps it, as it can go on", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* automation(copy, "paused")
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "automation" }])
    }),
  )

  it.effect("an automation that is done does not keep it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* automation(copy, "done")
      const report = yield* sweep()
      expect(report.report?.went.map((item) => item.name)).toEqual(["copy"])
    }),
  )

  it.effect("a copy a chat has open in this window keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const report = yield* sweep([path.join(copy, "src")])
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("a copy written to yesterday keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "README.md"), "two\n"))
      yield* Effect.promise(() => git(copy, "checkout", "--", "README.md"))
      yield* Effect.promise(() => fs.utimes(path.join(copy, "README.md"), new Date(), new Date()))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "recent" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("another link into it keeps it", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const { db } = yield* Database.Service
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(path.join(copy, "inside")) })
        .run()
        .pipe(Effect.orDie)
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "shared" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("with the switch off, nothing is looked at and nothing goes", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const service = yield* FolderCopies.Service
      const report = yield* service.sweep({ inUse: [] })
      expect(report).toEqual({ enabled: false })
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("turning the switch off while a sweep runs keeps it off", () =>
    Effect.gen(function* () {
      const { held } = yield* fixture()
      held.hold = true
      const service = yield* FolderCopies.Service
      yield* service.enable(true)
      const running = yield* service.sweep({ inUse: [] }).pipe(Effect.forkChild)
      yield* Deferred.await(held.entered)
      yield* service.enable(false)
      yield* Deferred.succeed(held.release, undefined)
      yield* Fiber.join(running)
      expect((yield* service.read()).enabled).toBe(false)
    }),
  )

  it.effect("it looks once a day, and a second ask the same day answers what the first found", () =>
    Effect.gen(function* () {
      const service = yield* FolderCopies.Service
      const first = yield* sweep()
      const second = yield* service.sweep({ inUse: [] })
      expect(second.report?.at).toBe(first.report!.at)
    }),
  )
})

// Discovery records every folder `git worktree list` reports, the person's own `git worktree add` folders included.
describe("a folder the person made", () => {
  it.effect("stays, however clean and old it is", () =>
    Effect.gen(function* () {
      const fixture = yield* Fixture
      const theirs = path.join(fixture.root, "their-own-folder")
      yield* Effect.promise(async () => {
        await git(fixture.main, "worktree", "add", "--detach", theirs, "HEAD")
        await age(theirs)
      })
      const { db } = yield* Database.Service
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(theirs), strategy: Worktree.StrategyID.make("git") })
        .run()
        .pipe(Effect.orDie)
      const service = yield* FolderCopies.Service
      yield* service.enable(true)
      const after = yield* service.sweep({ inUse: [] })
      expect(yield* Effect.promise(() => fs.stat(theirs).then(() => "there", () => "gone"))).toBe("there")
      expect(after.report?.went.map((item) => item.name)).toEqual(["copy"])
      expect(after.report?.stayed).toEqual([])
    }),
  )
})

// The list of a project's copies is taken once; after one goes, the rest must still be judged on what is there now.
describe("two clean copies of one project", () => {
  it.effect("both go in one look", () =>
    Effect.gen(function* () {
      const { root, main } = yield* fixture()
      const second = path.join(root, "data", "worktree", "one", "two")
      yield* Effect.promise(async () => {
        await git(main, "worktree", "add", "--detach", second, "HEAD")
        await age(second)
      })
      const { db } = yield* Database.Service
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(second), strategy: Worktree.StrategyID.make("git") })
        .run()
        .pipe(Effect.orDie)
      const report = yield* sweep()
      expect(report.report?.went.map((item) => item.name).sort()).toEqual(["copy", "two"])
      expect(report.report?.stayed).toEqual([])
    }),
  )
})

// A person may open a copy in the folder picker; that project's folder is not a copy to clear.
describe("a copy that is another project's folder", () => {
  it.effect("is never removed", () =>
    Effect.gen(function* () {
      const { copy } = yield* fixture()
      const otherID = Project.ID.make("opened-the-copy")
      const { db } = yield* Database.Service
      yield* db
        .insert(ProjectTable)
        .values({ id: otherID, worktree: AbsolutePath.make(copy), sandboxes: [], time_created: 1, time_updated: 1 })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: otherID, directory: AbsolutePath.make(copy) })
        .run()
        .pipe(Effect.orDie)
      const report = yield* sweep()
      expect(report.report?.went).toEqual([])
      expect(yield* exists(copy)).toBe(true)
    }),
  )
})

// A terminal someone left in the copy is somebody running in it, as a chat is.
const shell = (cwd: string): PersistentPty.Info => ({
  id: Pty.ID.make("pty_memory_disk"),
  title: "shell",
  command: "bash",
  args: [],
  cwd,
  status: "running",
  pid: 4321,
  sessionID: "ses_memory_disk" as never,
  userTitle: null,
  foregroundProcess: "bash",
  size: { cols: 80, rows: 24 },
  output: { head: 0, tail: 0 },
})

describe("a terminal running in a copy", () => {
  it.effect("keeps it", () =>
    Effect.gen(function* () {
      const { copy, terminals } = yield* fixture()
      terminals.push(shell(path.join(copy, "src")))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  // A shell left in the home folder, or at "/", is not working in every copy under it.
  it.effect("keeps it when one is opened while the copy is being looked at", () =>
    Effect.gen(function* () {
      const { copy, probe, terminals } = yield* fixture()
      probe.onRemote = () => void terminals.push(shell(copy))
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )

  it.effect("does not keep it from a folder above the copy", () =>
    Effect.gen(function* () {
      const { root, copy, terminals } = yield* fixture()
      terminals.push(shell(root))
      yield* sweep()
      expect(yield* exists(copy)).toBe(false)
    }),
  )

  it.effect("keeps it when the terminals cannot be asked", () =>
    Effect.gen(function* () {
      const { copy, probe } = yield* fixture()
      probe.terminalsDown = true
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "unreadable" }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )
})

// The look is slow (a fetch, then a size walk); a chat that starts during it must still be seen before the copy goes.
describe("a chat made while the copy is being looked at", () => {
  it.effect("keeps it", () =>
    Effect.gen(function* () {
      const { copy, probe } = yield* fixture()
      const { db } = yield* Database.Service
      probe.onRemote = () =>
        Effect.runSync(
          db
            .insert(SessionTable)
            .values({
              id: "ses_late" as never,
              project_id: projectID,
              slug: "late",
              directory: AbsolutePath.make(copy),
              version: "2.6.0",
              time_created: 1,
              time_updated: Date.now(),
            })
            .run()
            .pipe(Effect.orDie),
        )
      const report = yield* sweep()
      expect(report.report?.stayed).toEqual([{ name: "copy", reason: "open", count: 1 }])
      expect(yield* exists(copy)).toBe(true)
    }),
  )
})
