import { expect } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { Automation } from "@openrho/core/automation"
import { AutomationTable } from "@openrho/core/automation/sql"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Instance } from "@openrho/core/instance/service"
import { Permission } from "@openrho/core/permission"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Session } from "@openrho/core/session"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionInboxTable } from "@openrho/core/session/sql"
import { AbsolutePath } from "@openrho/schema/schema"
import { Tool } from "@openrho/schema/tool"
import { Workspace } from "@openrho/core/workspace"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { eq } from "drizzle-orm"
import { Clock, DateTime, Effect, Fiber, Layer, Schedule } from "effect"
import { rm } from "node:fs/promises"
import path from "node:path"
import { offlineModels } from "./fixture/models"
import { disabledPersistentPtyLayer } from "./fixture/persistent-pty"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Automation.node, Bus.node, Database.node, Instance.node, Session.node]), [
    offlineModels,
    PersistentPty.node.replace(disabledPersistentPtyLayer),
    SessionExecution.node.replace(
      Layer.mock(SessionExecution.Service, { wake: () => Effect.die("Shell actions must not wake a session") }),
    ),
  ]),
)

const command = "echo automation-output; exit 7"
const trigger = { type: "every", every: "1 hour" } as const

it.live("approves the fixed command once and records a failed exit without waking a session", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    yield* Effect.promise(() =>
      Bun.write(path.join(directory, "openrho.json"), JSON.stringify({ permission: { shell: "ask" } })),
    )
    const sessions = yield* Session.Service
    const session = yield* sessions.create({ location: { directory } })
    const instances = yield* Instance.Service
    const automations = yield* Automation.Service
    const invocation = Permission.invocation({
      sessionID: session.id,
      agent: Agent.defaultID,
      messageID: SessionMessage.ID.make("msg_automation_shell"),
      id: Tool.CallID.make("automation_create"),
    })
    const create = yield* automations
      .create({ name: "shell test", sessionID: session.id, trigger, action: { type: "shell", command } }, invocation)
      .pipe(Effect.forkChild)

    yield* Effect.gen(function* () {
      const permission = yield* Permission.Service
      const asks = yield* permission
        .forSession(session.id)
        .pipe(
          Effect.repeat({ until: (asks) => asks.length > 0, schedule: Schedule.spaced("10 millis") }),
          Effect.timeout("10 seconds"),
        )
      expect(asks).toMatchObject([
        {
          action: "shell",
          // PowerShell treats `exit` as a language statement, not a separate permission resource.
          resources: expect.arrayContaining(["echo automation-output"]),
          metadata: { automation: "shell test", trigger, unattended: true, command },
          source: invocation.source,
        },
      ])
      expect(asks[0]?.save).toBeUndefined()
      for (const ask of asks) yield* permission.reply({ requestID: ask.id, reply: "once" })
    }).pipe(instances.provide(session))

    const created = yield* Fiber.join(create)
    const database = yield* Database.Service
    yield* database.db
      .update(AutomationTable)
      .set({ next_due_at: yield* Clock.currentTimeMillis })
      .where(eq(AutomationTable.id, created.id))
      .run()
    yield* automations.tick
    const ran = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.lastOutput !== undefined, schedule: Schedule.spaced("10 millis") }),
        Effect.timeout("10 seconds"),
      )
    expect(ran).toMatchObject({
      status: "active",
      runCount: 1,
      lastOutcome: "failed",
      lastOutput: expect.stringMatching(/^Exit code: 7\s+automation-output/),
    })
    expect(yield* database.db.select().from(SessionInboxTable).all()).toEqual([])
  }),
)

it.live("reports a manual shell run as running until its command exits", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "slow",
      sessionID: session.id,
      trigger,
      // `sleep 1` works in both POSIX shells and PowerShell.
      action: { type: "shell", command: "sleep 1; echo slow-done" },
    })
    expect(created.running).toBeUndefined()

    // runNow returns once the command launches, while it still runs.
    expect(yield* automations.runNow(created.id)).toMatchObject({ runCount: 1, running: true })
    expect((yield* automations.list()).find((row) => row.id === created.id)?.running).toBe(true)

    const finished = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("10 seconds"),
      )
    expect(finished).toMatchObject({ lastOutcome: "fired", lastOutput: expect.stringContaining("slow-done") })
  }),
)

it.live("marks a shell run that came late and keeps the time it was due", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "late shell",
      sessionID: session.id,
      trigger,
      action: { type: "shell", command: "echo late-done" },
    })
    const database = yield* Database.Service
    const due = (yield* Clock.currentTimeMillis) - 2 * 60_000
    yield* database.db
      .update(AutomationTable)
      .set({ next_due_at: due })
      .where(eq(AutomationTable.id, created.id))
      .run()
    yield* automations.tick
    const finished = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.lastOutput !== undefined, schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("10 seconds"),
      )
    expect(finished).toMatchObject({
      lastOutcome: "late",
      lastDueAt: DateTime.makeUnsafe(due),
      lastOutput: expect.stringContaining("late-done"),
    })
  }),
)

// The background service ends itself once nothing runs. A last (or only) shell run marks its row done as it launches,
// so no active row is left while the command and the writer of its result still run: the run itself is counted.
it.live("counts a one-shot shell run as running after its row is done, until its result is recorded", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const before = yield* automations.runs
    const created = yield* automations.create({
      name: "once",
      sessionID: session.id,
      // Far enough ahead that a busy machine still creates it before its time.
      trigger: { type: "at", at: new Date((yield* Clock.currentTimeMillis) + 3000).toISOString() },
      action: { type: "shell", command: "sleep 1; echo slow-done" },
    })

    yield* Effect.sleep("3100 millis")
    yield* automations.tick
    const launched = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.status === "done", schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("5 seconds"),
      )
    expect(launched).toMatchObject({ status: "done", running: true })
    expect(yield* automations.waiting).toBe(false)
    expect(yield* automations.runs).toEqual({ running: before.running + 1, started: before.started + 1 })

    const finished = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("10 seconds"),
      )
    expect(finished).toMatchObject({ lastOutcome: "fired", lastOutput: expect.stringContaining("slow-done") })
    expect(yield* automations.runs).toEqual({ running: before.running, started: before.started + 1 })
  }),
  { timeout: 30_000 },
)

it.live("stops a running command at once, and says who ended it", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "slow",
      sessionID: session.id,
      trigger,
      action: { type: "shell", command: "sleep 30; echo late" },
    })

    expect(yield* automations.runNow(created.id)).toMatchObject({ runCount: 1, running: true })
    expect((yield* automations.stop(created.id)).status).toBe("paused")

    // Killed with its fiber: the run ends in a moment, not thirty seconds from now.
    const finished = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("5 seconds"),
      )
    expect(finished).toMatchObject({ status: "paused", lastOutcome: "stopped" })
    expect(yield* automations.runHistory(created.id)).toMatchObject({
      runs: [{ run: 1, outcome: "stopped", usage: { cost: 0 } }],
      total: { cost: 0 },
      unknown: 0,
    })
  }),
  { timeout: 30_000 },
)

// A one-shot's row is done as soon as its command starts, so the stop has to say who ended the run that is still going.
it.live("stop on a running one-shot command says who ended it", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "once",
      sessionID: session.id,
      trigger: { type: "at", at: "in 1 minute" },
      action: { type: "shell", command: "sleep 30; echo late" },
    })
    const database = yield* Database.Service
    yield* database.db
      .update(AutomationTable)
      .set({ next_due_at: yield* Clock.currentTimeMillis })
      .where(eq(AutomationTable.id, created.id))
      .run()
    yield* automations.tick
    expect(yield* automations.get(created.id)).toMatchObject({ status: "done", running: true })

    expect(yield* automations.stop(created.id)).toMatchObject({
      status: "done",
      lastOutcome: "stopped",
      lastOutput: "You stopped it",
    })
    // Killed with its fiber, and the run that was going is recorded as stopped.
    const finished = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("20 millis") }),
        Effect.timeout("5 seconds"),
      )
    expect(finished).toMatchObject({ status: "done", lastOutcome: "stopped", lastOutput: "You stopped it" })
    expect(yield* automations.runHistory(created.id)).toMatchObject({
      runs: [{ run: 1, outcome: "stopped", usage: { cost: 0 } }],
      total: { cost: 0 },
      unknown: 0,
    })
  }),
  { timeout: 30_000 },
)

it.live("stop on an idle command leaves what its last run said", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "quick",
      sessionID: session.id,
      trigger,
      action: { type: "shell", command: "echo done-ok" },
    })

    yield* automations.runNow(created.id)
    yield* automations.get(created.id).pipe(
      Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("20 millis") }),
      Effect.timeout("20 seconds"),
    )

    expect(yield* automations.stop(created.id)).toMatchObject({
      status: "paused",
      lastOutcome: "fired",
      lastOutput: expect.stringContaining("done-ok"),
    })
  }),
  { timeout: 40_000 },
)

it.live("pauses a command whose session becomes confined to a workspace environment", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    yield* Effect.promise(() => Bun.write(path.join(directory, "openrho.json"), JSON.stringify({ automations: true })))
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "confined",
      sessionID: session.id,
      trigger,
      action: { type: "shell", command: "echo should-not-run" },
    })

    // This fixture does not run the session inbox. Project the move directly.
    const bus = yield* Bus.Service
    yield* bus.publish(SessionEvent.Moved, {
      sessionID: session.id,
      location: { directory, workspaceID: Workspace.ID.make("wrk_automation_shell") },
      projectID: session.projectID,
    })

    const database = yield* Database.Service
    yield* database.db
      .update(AutomationTable)
      .set({ next_due_at: yield* Clock.currentTimeMillis })
      .where(eq(AutomationTable.id, created.id))
      .run()
    yield* automations.tick
    expect(yield* automations.get(created.id)).toMatchObject({
      status: "paused",
      runCount: 0,
      lastOutput: "The session that authorized this command runs in a workspace environment",
    })
  }),
)

it.live("uses the saved location after the creating session moves and pauses if that directory disappears", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    const destination = AbsolutePath.make((yield* tmpdirScoped()).path)
    yield* Effect.promise(() => Bun.write(path.join(directory, "openrho.json"), JSON.stringify({ automations: true })))
    const sessions = yield* Session.Service
    const session = yield* sessions.create({
      location: { directory },
      permissions: [{ action: "shell", resource: "*", effect: "allow" }],
    })
    const automations = yield* Automation.Service
    const created = yield* automations.create({
      name: "saved location",
      sessionID: session.id,
      trigger,
      action: { type: "shell", command: "echo automation-output" },
    })
    const directories: string[] = []
    const instances = yield* Instance.Service
    yield* Effect.gen(function* () {
      const hooks = yield* PluginHooks.Service
      yield* hooks.register("shell", "create.before", (input) =>
        Effect.sync(() => {
          directories.push(input.cwd)
        }),
      )
    }).pipe(instances.provide(session))

    // This fixture does not run the session inbox. Project the move directly.
    const bus = yield* Bus.Service
    yield* bus.publish(SessionEvent.Moved, {
      sessionID: session.id,
      location: { directory: destination },
      projectID: session.projectID,
    })
    expect((yield* sessions.get(session.id)).location.directory).toBe(destination)

    const database = yield* Database.Service
    const tick = Effect.gen(function* () {
      yield* database.db
        .update(AutomationTable)
        .set({ next_due_at: yield* Clock.currentTimeMillis })
        .where(eq(AutomationTable.id, created.id))
        .run()
      yield* automations.tick
    })
    yield* tick
    const ran = yield* automations
      .get(created.id)
      .pipe(
        Effect.repeat({ until: (row) => row.lastOutput !== undefined, schedule: Schedule.spaced("10 millis") }),
        Effect.timeout("10 seconds"),
      )
    expect(ran).toMatchObject({ lastOutcome: "fired", lastOutput: expect.stringContaining("automation-output") })
    expect(directories).toEqual([directory])

    yield* Effect.promise(() => rm(directory, { recursive: true, force: true }))
    yield* tick
    expect(yield* automations.get(created.id)).toMatchObject({
      status: "paused",
      runCount: 1,
      lastOutput: `Directory no longer exists: ${directory}`,
    })
    expect(directories).toEqual([directory])
  }),
)

it.live("rejects a shell action that changes to a denied external directory", () =>
  Effect.gen(function* () {
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    yield* Effect.promise(() =>
      Bun.write(
        path.join(directory, "openrho.json"),
        JSON.stringify({
          permission: { shell: "allow", external_directory: "deny" },
        }),
      ),
    )
    const sessions = yield* Session.Service
    const session = yield* sessions.create({ location: { directory } })
    const automations = yield* Automation.Service
    const error = yield* automations
      .create(
        {
          name: "outside",
          sessionID: session.id,
          trigger,
          action: { type: "shell", command: "cd ..; echo outside" },
        },
        Permission.invocation({
          sessionID: session.id,
          agent: Agent.defaultID,
          messageID: SessionMessage.ID.make("msg_external_directory"),
          id: Tool.CallID.make("automation_create"),
        }),
      )
      .pipe(Effect.flip)
    expect(error).toMatchObject({
      _tag: "Permission.BlockedError",
      permission: "external_directory",
    })
    expect(yield* automations.list()).toEqual([])
  }),
)

it.live("scheduled code uses session capabilities after one-time approval", () =>
  Effect.gen(function* () {
    const server = yield* Effect.acquireRelease(
      Effect.sync(() => Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("ready") })),
      (server) => Effect.promise(() => server.stop(true)),
    )
    const sessions = yield* Session.Service
    const automations = yield* Automation.Service
    const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
    yield* Effect.promise(() =>
      Bun.write(
        path.join(directory, "openrho.json"),
        JSON.stringify({
          experimental: { full_codemode: true },
          permission: {
            execute: "allow",
            shell: "ask",
            webfetch: "ask",
            read: "ask",
            edit: "ask",
            external_directory: "ask",
            glob: "ask",
          },
        }),
      ),
    )
    yield* Effect.promise(() => Bun.write(path.join(directory, "fixture.txt"), "fixture contents"))
    const session = yield* sessions.create({ location: { directory } })
    const creating = yield* automations
      .create({
        name: "check capabilities",
        sessionID: session.id,
        trigger,
        action: {
          type: "code",
          args: server.url.href,
          code: `
              const file = Bun.file(path.resolve("fixture.txt"))
              const files = await new Bun.Glob("*.txt").scan()
              await Bun.write("result.txt", await file.text())
              const shell = await tools.shell({ command: "echo automation-output", description: "Print a test line" })
              const text = await (await fetch(args)).text()
              return { state: { files, output: shell.output.trim(), exitCode: shell.exitCode, text }, done: true }
            `,
        },
      })
      .pipe(Effect.forkChild)
    const instances = yield* Instance.Service
    yield* Effect.gen(function* () {
      const permission = yield* Permission.Service
      for (const action of ["shell", "webfetch", "read", "external_directory", "edit"]) {
        const asks = yield* permission
          .forSession(session.id)
          .pipe(
            Effect.repeat({ until: (asks) => asks.length > 0, schedule: Schedule.spaced("10 millis") }),
            Effect.timeout("10 seconds"),
          )
        expect(asks).toMatchObject([
          { action, resources: expect.arrayContaining(["*"]), metadata: { unattended: true, tools: ["shell"] } },
        ])
        expect(asks[0]?.save).toBeUndefined()
        for (const ask of asks) yield* permission.reply({ requestID: ask.id, reply: "once" })
      }
    }).pipe(instances.provide(session))
    // An unexpected extra request would keep creation waiting for approval.
    const created = yield* Fiber.join(creating).pipe(Effect.timeout("10 seconds"))
    // Run now instead of waiting for the one-hour interval.
    const database = yield* Database.Service
    yield* database.db
      .update(AutomationTable)
      .set({ next_due_at: yield* Clock.currentTimeMillis })
      .where(eq(AutomationTable.id, created.id))
      .run()
    yield* automations.tick
    expect(yield* automations.get(created.id)).toMatchObject({
      status: "done",
      lastOutcome: "fired",
      state: { files: ["fixture.txt"], output: "automation-output", exitCode: 0, text: "ready" },
    })
    expect(yield* Effect.promise(() => Bun.file(path.join(directory, "result.txt")).text())).toBe("fixture contents")
  }),
)
