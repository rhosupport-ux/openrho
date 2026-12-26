import { describe, expect, test } from "bun:test"
import { Context, Duration, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import path from "node:path"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Environment } from "@openrho/core/environment/index"
import type { FileSystem } from "@openrho/core/filesystem"
import { Form } from "@openrho/core/form"
import { Job } from "@openrho/core/job"
import { Location } from "@openrho/core/location"
import { LocationServiceMap, type LocationServices } from "@openrho/core/location-services"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { Project } from "@openrho/core/project"
import { QuietCommands } from "@openrho/core/quiet-commands"
import type { CommandLife } from "@openrho/core/rho/command-life"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionStore } from "@openrho/core/session/store"
import { Shell } from "@openrho/core/shell"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { hostEnvironmentLayer } from "./fixture/environment"
import { location } from "./fixture/location"
import { makeLocationServiceMap } from "./fixture/location-service-map"
import { disabledPersistentPtyLayer } from "./fixture/persistent-pty"
import { until } from "./fixture/shell-daemon"
import { tmpdirScoped } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { globalProjectNode } from "./lib/project"

describe("what happens to a command", () => {
  const HOUR = 3_600_000
  const still = { cpu: 1_000, bytes: 5_000, serves: false, programs: "10 11", waits: false }
  const facts: QuietCommands.Facts = { archived: false, working: false, kept: false, asked: false, quiet: 4 * HOUR }
  const long = { cpu: 1_000, bytes: 5_000, programs: "10 11", ago: 300_000 }

  test.each<[string, Partial<QuietCommands.Facts>, QuietCommands.Verdict]>([
    ["quiet for a short time", { quiet: HOUR }, "leave"],
    ["quiet for long, nothing known yet", {}, "look"],
    ["seen once", { life: still }, "look"],
    ["seen a moment ago", { before: { ...long, ago: 5_000 } }, "leave"],
    ["still between two looks", { life: still, before: long }, "ask"],
    ["a connection that only stays open", { life: { ...still, cpu: 1_020 }, before: long }, "ask"],
    ["at work without a word", { life: { ...still, cpu: 200_000 }, before: long }, "alive"],
    ["a dev server", { life: { ...still, serves: true }, before: long }, "alive"],
    ["workers that come and go", { life: { ...still, cpu: 900 }, before: long }, "alive"],
    ["a quiet download", { life: { ...still, bytes: 2_000_000 }, before: long }, "alive"],
    ["a connection that is kept open", { life: { ...still, bytes: 40_000 }, before: long }, "ask"],
    ["nobody answered, and it was not looked at since", { unanswered: true, life: still }, "look"],
    ["nobody answered, and it is still quiet", { unanswered: true, life: still, before: long }, "end"],
    [
      "nobody answered, and it is at work now",
      { unanswered: true, life: { ...still, cpu: 2e5 }, before: long },
      "alive",
    ],
    ["a loop that starts new programs", { life: { ...still, programs: "10 12" }, before: long }, "alive"],
    ["a loop between two looks", { life: { ...still, waits: true } }, "alive"],
    ["a loop whose chat was put away", { archived: true, life: { ...still, waits: true } }, "end"],
    ["asked already", { asked: true }, "leave"],
    ["the person keeps it", { kept: true }, "leave"],
    ["its chat has a turn at work", { working: true, life: still, before: long }, "leave"],
    ["its chat was put away", { archived: true, quiet: 0 }, "look"],
    ["its chat was put away while it was asked about", { archived: true, asked: true, life: still }, "end"],
    ["its chat was put away, and it serves", { archived: true, life: { ...still, serves: true } }, "alive"],
    ["its chat was put away while a turn is at work", { archived: true, working: true, life: still }, "leave"],
  ])("%s", (_name, change, verdict) => {
    expect(QuietCommands.decide({ ...facts, ...change }, 3 * HOUR)).toBe(verdict)
  })
})

// Real shells, jobs, questions and chats; only what the system says about a program is made up, and the clock.
const setup = Effect.fn(function* (life: () => CommandLife.Life | undefined) {
  const data = (yield* tmpdirScoped()).path
  const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
  const looks: number[] = []
  const locations = Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      return yield* makeLocationServiceMap(
        (ref: Location.Ref) =>
          // Only these two services of a folder are used.
          // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
          Layer.merge(
            Form.layer.pipe(Layer.provide(Layer.succeed(Bus.Service, bus))),
            AppNodeBuilder.build(Shell.node, [
              Location.node.replace(Layer.succeed(Location.Service, Location.Service.of(location(ref)))),
              Global.node.replace(Global.layerWith({ data, state: path.join(data, "state") })),
              Config.node.replace(Config.testLayer()),
              Environment.node.replace(hostEnvironmentLayer),
              PersistentPty.node.replace(disabledPersistentPtyLayer),
            ]),
          ).pipe(Layer.fresh) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
        { idleTimeToLive: Duration.infinity },
      )
    }),
  )
  const context = yield* Layer.build(
    AppNodeBuilder.build(
      LayerNode.group([
        Bus.node,
        Job.node,
        SessionStore.node,
        LocationServiceMap.node,
        Session.node,
        QuietCommands.node,
      ]),
      [
        Bus.node.replace(Bus.configured({ persist: true })),
        Project.node.replace(globalProjectNode),
        SessionExecution.node.replace(SessionExecution.noopLayer),
        LocationServiceMap.node.replace(
          makeGlobalNode({ service: LocationServiceMap.Service, layer: locations, deps: [Bus.node] }),
        ),
        QuietCommands.node.replace(
          makeGlobalNode({
            service: QuietCommands.Service,
            layer: QuietCommands.layer({
              look: async (pid) => {
                looks.push(pid)
                return life()
              },
            }),
            deps: [Bus.node, Job.node, LocationServiceMap.node, Session.node, SessionExecution.node, SessionStore.node],
          }),
        ),
      ],
    ),
  )
  const sessions = Context.get(context, Session.Service)
  const jobs = Context.get(context, Job.Service)
  const map = Context.get(context, LocationServiceMap.Service)
  const session = yield* sessions.create({ location: Location.Ref.make({ directory }) })
  const folder = yield* map.contextEffect(session.location)
  const shell = Context.get(folder, Shell.Service)
  const forms = Context.get(folder, Form.Service)
  // As the shell tool does it: the job has the command's number, and cancelling it stops the command.
  const background = Effect.fn(function* (command: string, sessionID = session.id) {
    const info = yield* shell.create({ command, shell: "/bin/sh", metadata: { sessionID } })
    yield* jobs.start({
      id: info.id,
      type: "shell",
      background: true,
      recovery: { kind: "shell", sessionID, shellID: info.id, command },
      run: shell.wait(info.id).pipe(Effect.as("done")),
      cancel: shell.stop(info.id, "killed").pipe(Effect.ignore),
    })
    return info.id
  })
  // As Code Mode does it: the script has the number, and its commands belong to the chat.
  const script = Effect.fn(function* (commands: readonly string[]) {
    const infos = yield* Effect.forEach(commands, (command) =>
      shell.create({ command, shell: "/bin/sh", metadata: { sessionID: session.id } }),
    )
    yield* jobs.start({
      id: "cm_script",
      type: "codemode",
      background: true,
      recovery: { kind: "codemode", sessionID: session.id, jobID: "cm_script" },
      run: Effect.never.pipe(
        Effect.onInterrupt(() =>
          Effect.forEach(infos, (info) => shell.stop(info.id, "killed").pipe(Effect.ignore), { discard: true }),
        ),
      ),
    })
    return infos.map((info) => info.id)
  })
  // The sweep reads real files between two ticks of the test clock.
  const pass = Effect.fn(function* (hours: number) {
    for (let step = 0; step < hours * 12; step++) {
      yield* TestClock.adjust("5 minutes")
      yield* Effect.promise(() => Bun.sleep(5))
    }
  })
  // As many ticks as it takes: on a busy machine the sweep needs more real time than a tick gives it.
  const passUntil = Effect.fn(function* <E>(check: Effect.Effect<boolean, E>) {
    for (let step = 0; step < 400; step++) {
      if (yield* check) return
      yield* pass(1 / 12)
    }
    return yield* Effect.die(new Error("it never came to that"))
  })
  const asked = (count: number) => passUntil(forms.list().pipe(Effect.map((list) => list.length === count)))
  const status = (id: Parameters<typeof shell.get>[0]) => shell.get(id).pipe(Effect.map((info) => info.status))
  return { sessions, jobs, session, shell, forms, background, script, pass, passUntil, asked, status, looks }
})

const still = () => ({ cpu: 1_000, bytes: 5_000, serves: false, programs: "10", waits: false })
const notes = (sessions: Session.Interface, sessionID: Session.ID) =>
  sessions.inbox(sessionID).pipe(Effect.map((items) => JSON.stringify(items)))

describe.skipIf(process.platform === "win32")("a chat ends clean", () => {
  it.effect("a silent command is asked about once, and ended when nobody answers", () =>
    Effect.gen(function* () {
      const env = yield* setup(still)
      const id = yield* env.background("sleep 1000")
      yield* env.pass(2.5)
      expect(env.looks).toEqual([])
      expect(yield* env.forms.list()).toEqual([])
      yield* env.asked(1)
      const asked = yield* env.forms.list()
      expect(asked).toHaveLength(1)
      expect(asked[0]).toMatchObject({ sessionID: env.session.id, fields: [{ key: "keep", title: "sleep 1000" }] })
      expect(yield* env.status(id)).toBe("running")
      yield* env.pass(2)
      expect(yield* env.status(id)).toBe("running")
      yield* env.passUntil(env.status(id).pipe(Effect.map((status) => status === "killed")))
      expect(yield* env.forms.list()).toEqual([])
      expect(yield* env.jobs.runningBackground).toEqual([])
      expect(yield* notes(env.sessions, env.session.id)).toContain("was ended")
    }),
  )

  it.effect("what began to serve while nobody answered is not ended", () =>
    Effect.gen(function* () {
      let serves = false
      const env = yield* setup(() => ({ ...still(), serves }))
      const id = yield* env.background("sleep 1011")
      yield* env.asked(1)
      serves = true
      const looks = env.looks.length
      yield* env.asked(0)
      yield* env.passUntil(Effect.sync(() => env.looks.length > looks))
      yield* env.pass(1)
      expect(yield* env.status(id)).toBe("running")
      // Quiet again, it is asked about again.
      serves = false
      yield* env.asked(1)
      expect(yield* env.status(id)).toBe("running")
    }),
  )

  it.effect("the answer decides: ended at once, or never asked again", () =>
    Effect.gen(function* () {
      const env = yield* setup(still)
      const gone = yield* env.background("sleep 1001")
      const kept = yield* env.background("sleep 1002")
      yield* env.asked(2)
      for (const form of yield* env.forms.list())
        yield* env.forms.reply({
          id: form.id,
          answer: { keep: form.fields[0].title === "sleep 1001" ? "end" : "keep" },
        })
      yield* until(env.status(gone).pipe(Effect.map((status) => status === "killed")))
      yield* env.pass(12)
      expect(yield* env.status(kept)).toBe("running")
      expect(yield* env.forms.list()).toEqual([])
    }),
  )

  it.effect("a dev server is never asked about, nor a command the system tells nothing about", () =>
    Effect.gen(function* () {
      let life: CommandLife.Life | undefined = { ...still(), serves: true }
      const env = yield* setup(() => life)
      const id = yield* env.background("sleep 1003")
      yield* env.pass(8)
      life = undefined
      yield* env.pass(8)
      expect(env.looks.length).toBeGreaterThan(2)
      expect(yield* env.forms.list()).toEqual([])
      expect(yield* env.status(id)).toBe("running")
    }),
  )

  it.effect("the question goes when the command ends by itself", () =>
    Effect.gen(function* () {
      const env = yield* setup(still)
      const id = yield* env.background("sleep 1004")
      yield* env.asked(1)
      yield* env.shell.stop(id, "killed")
      yield* until(env.forms.list().pipe(Effect.map((list) => list.length === 0)))
      expect(yield* notes(env.sessions, env.session.id)).toBe("[]")
    }),
  )

  it.effect("putting a chat away ends its commands and its helpers' at once, and leaves another chat's", () =>
    Effect.gen(function* () {
      const env = yield* setup(still)
      const helper = yield* env.sessions.create({ parentID: env.session.id })
      const other = yield* env.sessions.create({ location: env.session.location })
      const own = yield* env.background("sleep 1005")
      const helped = yield* env.background("sleep 1006", helper.id)
      const others = yield* env.background("sleep 1007", other.id)
      yield* env.sessions.archive(env.session.id)
      for (const id of [own, helped]) yield* until(env.status(id).pipe(Effect.map((status) => status === "killed")))
      expect(yield* env.status(others)).toBe("running")
    }),
  )

  it.effect("a script is asked about by its commands, and left alone while one of them still speaks", () =>
    Effect.gen(function* () {
      const env = yield* setup(still)
      const own = yield* env.background("sleep 1009")
      const ids = yield* env.script(["sleep 1010", "while :; do echo x; sleep 0.01; done"])
      yield* env.asked(1)
      expect((yield* env.forms.list()).map((form) => form.fields[0].title)).toEqual(["sleep 1009"])
      yield* env.shell.stop(ids[1], "killed")
      yield* env.passUntil(env.status(own).pipe(Effect.map((status) => status === "killed")))
      yield* env.asked(1)
      const asked = yield* env.forms.list()
      expect(asked.map((form) => form.fields[0].title)).toEqual(["sleep 1010"])
      yield* env.forms.reply({ id: asked[0].id, answer: { keep: "end" } })
      yield* until(env.status(ids[0]).pipe(Effect.map((status) => status === "killed")))
      expect(yield* env.jobs.runningBackground).toEqual([])
      expect(yield* notes(env.sessions, env.session.id)).toContain("The background script cm_script was ended")
    }),
  )

  it.effect("a dev server of a chat that is put away stays, and is looked at once", () =>
    Effect.gen(function* () {
      const env = yield* setup(() => ({ ...still(), serves: true }))
      const id = yield* env.background("sleep 1008")
      yield* env.sessions.archive(env.session.id)
      yield* until(() => env.looks.length > 0)
      yield* env.pass(12)
      expect(yield* env.status(id)).toBe("running")
      expect(env.looks).toHaveLength(1)
      expect(yield* env.jobs.runningBackground).toHaveLength(1)
    }),
  )
})
