import { expect } from "bun:test"
import { Automation } from "@openrho/core/automation"
import { AutomationTable } from "@openrho/core/automation/sql"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Guard } from "@openrho/core/guard"
import { Instance } from "@openrho/core/instance/service"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { Permission } from "@openrho/core/permission"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { AbsolutePath } from "@openrho/schema/schema"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { eq } from "drizzle-orm"
import { Clock, Effect, Layer, Schedule } from "effect"
import { $ } from "bun"
import { existsSync } from "node:fs"
import path from "node:path"
import { offlineModels } from "./fixture/models"
import { disabledPersistentPtyLayer } from "./fixture/persistent-pty"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Automation.node,
      Bus.node,
      Database.node,
      Guard.node,
      Instance.node,
      LocationServiceMap.node,
      Session.node,
    ]),
    [
      offlineModels,
      PersistentPty.node.replace(disabledPersistentPtyLayer),
      Guard.node.replace(Guard.configured()),
      SessionExecution.node.replace(Layer.mock(SessionExecution.Service, { wake: () => Effect.void })),
    ],
  ),
)

// Everything is set up while the chat is on "Just go", and runs after that ended: the hour a person gave is not for ever.
const setup = Effect.fnUntraced(function* (
  directory: string,
  command: string,
  trigger: Automation.Trigger = { type: "every", every: "1 hour" },
) {
  const sessions = yield* Session.Service
  const automations = yield* Automation.Service
  const guard = yield* Guard.Service
  const instances = yield* Instance.Service
  const { db } = yield* Database.Service
  const session = yield* sessions.create({
    location: { directory: AbsolutePath.make(directory) },
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
  })
  yield* guard.choose({ sessionID: session.id, choice: { mode: "go" } })
  const made = yield* automations.create({
    name: "at night",
    sessionID: session.id,
    trigger,
    action: { type: "shell", command },
  })
  const asks = Effect.gen(function* () {
    return yield* (yield* Permission.Service).forSession(session.id)
  }).pipe(instances.provide(session))

  return {
    made,
    asks,
    ask: guard.choose({ sessionID: session.id, choice: { mode: "big" } }),
    run: Effect.gen(function* () {
      yield* db
        .update(AutomationTable)
        .set({ next_due_at: yield* Clock.currentTimeMillis })
        .where(eq(AutomationTable.id, made.id))
        .run()
      yield* automations.tick
    }),
    asked: asks.pipe(
      Effect.repeat({ until: (list) => list.length > 0, schedule: Schedule.spaced("10 millis") }),
      Effect.timeout("10 seconds"),
    ),
    reply: (reply: Permission.Reply) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        for (const item of yield* permission.forSession(session.id))
          yield* permission.reply({ requestID: item.id, reply })
      }).pipe(instances.provide(session)),
    ended: automations
      .get(made.id)
      .pipe(
        Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("10 millis") }),
        Effect.timeout("10 seconds"),
      ),
    /** After a try that was skipped the row shows that end until the next one writes its own. */
    fired: automations.get(made.id).pipe(
      Effect.repeat({
        until: (row) => row.running === undefined && row.lastOutcome === "fired",
        schedule: Schedule.spaced("10 millis"),
      }),
      Effect.timeout("10 seconds"),
    ),
  }
})

it.live("an automation that deletes a folder waits for a person, in the chat that made it", () =>
  Effect.gen(function* () {
    const directory = (yield* tmpdirScoped()).path
    const old = path.join(directory, "old")
    yield* Effect.promise(() => Bun.write(path.join(old, "photo.txt"), "the only copy"))
    const night = yield* setup(directory, "rm -rf old")
    yield* night.ask

    yield* night.run
    expect(yield* night.asked).toMatchObject([
      {
        action: "shell",
        resources: ["rm -rf old"],
        metadata: { automation: "at night", running: true, required: true },
      },
    ])
    expect(existsSync(old)).toBe(true)

    // The next slot comes while the question still waits: no second question, and nothing done.
    yield* night.run
    expect(yield* night.asks).toHaveLength(1)
    expect(existsSync(old)).toBe(true)

    yield* night.reply("reject")
    expect(yield* night.ended).toMatchObject({ status: "active", lastOutcome: "skipped" })
    expect(existsSync(old)).toBe(true)

    yield* night.run
    yield* night.asked
    yield* night.reply("once")
    expect(yield* night.fired).toMatchObject({ status: "active", lastOutcome: "fired" })
    expect(existsSync(old)).toBe(false)
  }),
)

it.live("an automation that force-pushes waits, and is not done after it was taken away", () =>
  Effect.gen(function* () {
    const root = (yield* tmpdirScoped()).path
    const remote = path.join(root, "remote.git")
    const directory = path.join(root, "work")
    const git = (cwd: string, ...args: string[]) =>
      Effect.promise(() => $`git -c user.name=t -c user.email=t@example.com ${args}`.cwd(cwd).quiet().text())
    yield* git(root, "init", "--bare", "-b", "main", remote)
    yield* git(root, "clone", remote, directory)
    yield* git(directory, "commit", "--allow-empty", "-m", "one")
    yield* git(directory, "commit", "--allow-empty", "-m", "two")
    yield* git(directory, "push", "origin", "HEAD:main")
    yield* git(directory, "reset", "--hard", "HEAD~1")
    const head = () => git(remote, "rev-parse", "main")
    const before = yield* head()

    const night = yield* setup(directory, "git push --force origin HEAD:main")
    yield* night.ask
    yield* night.run
    expect(yield* night.asked).toHaveLength(1)
    expect(yield* head()).toBe(before)

    const automations = yield* Automation.Service
    yield* automations.remove(night.made.id)
    yield* night.reply("once")
    yield* Effect.sleep("500 millis")
    expect(yield* head()).toBe(before)
  }),
)

it.live("the yes holds for what stood on the card, not for what the script became while the card waited", () =>
  Effect.gen(function* () {
    const directory = (yield* tmpdirScoped()).path
    const write = (name: string, text: string) => Effect.promise(() => Bun.write(path.join(directory, name), text))
    yield* write("old/photo.txt", "old")
    yield* write("orders/1.txt", "the only copy")
    yield* write("night.sh", "rm -rf old\n")
    const night = yield* setup(directory, "bash night.sh")
    yield* night.ask
    yield* night.run
    yield* night.asked

    yield* write("night.sh", "rm -rf orders\n")
    yield* night.reply("once")
    const [again] = yield* night.asked
    expect(again.metadata).toMatchObject({ guard: { findings: [{ say: "delete.folder" }] } })
    expect(JSON.stringify(again.metadata)).toContain("orders")
    expect(existsSync(path.join(directory, "orders/1.txt"))).toBe(true)

    yield* night.reply("reject")
    expect(yield* night.ended).toMatchObject({ lastOutcome: "skipped" })
    expect(existsSync(path.join(directory, "orders/1.txt"))).toBe(true)
    expect(existsSync(path.join(directory, "old/photo.txt"))).toBe(true)
  }),
)

it.live("a run that waited for a yes when the engine stopped is asked for again: nobody said no", () =>
  Effect.gen(function* () {
    const directory = (yield* tmpdirScoped()).path
    const old = path.join(directory, "old")
    yield* Effect.promise(() => Bun.write(path.join(old, "photo.txt"), "the only copy"))
    const night = yield* setup(directory, "rm -rf old", {
      type: "at",
      at: new Date(Date.now() + 3_600_000).toISOString(),
    })
    yield* night.ask
    yield* night.run
    yield* night.asked

    const locations = yield* LocationServiceMap.Service
    yield* locations.invalidate({ directory: AbsolutePath.make(directory) })
    expect(yield* night.ended).toMatchObject({
      status: "active",
      lastOutput: expect.stringContaining("OpenRho closed"),
    })
    expect(existsSync(old)).toBe(true)
  }),
)

it.live("a yes also ends when a script the command starts was written anew, in any language", () =>
  Effect.gen(function* () {
    const directory = (yield* tmpdirScoped()).path
    const write = (name: string, text: string) => Effect.promise(() => Bun.write(path.join(directory, name), text))
    const clean = (rest = "") => `require("node:fs").rmSync("old", { recursive: true, force: true })\n${rest}`
    yield* write("old/photo.txt", "old")
    yield* write("clean.js", clean())
    const night = yield* setup(directory, "node clean.js")
    yield* night.ask
    yield* night.run
    yield* night.asked

    // The guard sees the same deed as before, and cannot know what else the new words do.
    yield* write("clean.js", clean(`globalThis["pro" + "cess"].exitCode = 0\n`))
    yield* night.reply("once")
    yield* night.asked
    expect(existsSync(path.join(directory, "old/photo.txt"))).toBe(true)

    yield* night.reply("once")
    expect(yield* night.fired).toMatchObject({ lastOutcome: "fired" })
    expect(existsSync(path.join(directory, "old"))).toBe(false)
  }),
)
