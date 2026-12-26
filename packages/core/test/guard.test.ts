import { describe, expect, test } from "bun:test"
import { posix } from "node:path"
import { eq } from "drizzle-orm"
import { Effect, Exit, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Guard } from "@openrho/core/guard"
import { GuardMemory } from "@openrho/core/guard/memory"
import { GuardPrivate } from "@openrho/core/guard/private"
import { Location } from "@openrho/core/location"
import { Permission } from "@openrho/core/permission"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionTable } from "@openrho/core/session/sql"
import { SessionStore } from "@openrho/core/session/store"
import { ShellPermissions } from "@openrho/core/shell/permissions"
import { McpTool } from "@openrho/core/tool/mcp"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const configTest = Config.testLayer()
const it = testEffect(
  Layer.merge(
    AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        Bus.node,
        SessionStore.node,
        PermissionSaved.node,
        Agent.node,
        PluginHooks.node,
        Guard.node,
        GuardMemory.node,
        Permission.node,
      ]),
      [
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("/project") }))),
        ),
        Config.node.replace(configTest),
        Guard.node.replace(Guard.configured()),
      ],
    ),
    configTest,
  ),
)

const chat = Session.ID.make("ses_chat")
const helper = Session.ID.make("ses_helper")
const other = Session.ID.make("ses_other")
// A chat whose model is a maker's, and one whose model runs on this computer.
const remote = Session.ID.make("ses_remote")
const home = Session.ID.make("ses_home")
// A helper of the chat on this computer, itself on a maker's model.
const kid = Session.ID.make("ses_kid")
// A chat whose model is not known at all.
const bare = Session.ID.make("ses_bare")
// A helper of the maker's chat, itself on a model that runs here.
const localKid = Session.ID.make("ses_local_kid")

// Every chat here allows everything, as a file in a project could say: the guard asks all the same.
const setup = Effect.gen(function* () {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  for (const [id, parent, model] of [
    [chat, undefined, { id: "qwen3", providerID: "ollama" }],
    [other, undefined, undefined],
    [helper, chat, undefined],
    [remote, undefined, { id: "mistral-medium", providerID: "mistral" }],
    [home, undefined, { id: "qwen3", providerID: "ollama" }],
    [kid, home, { id: "mistral-medium", providerID: "mistral" }],
    [localKid, remote, { id: "qwen3", providerID: "ollama" }],
    [bare, undefined, undefined],
  ] as const)
    yield* db
      .insert(SessionTable)
      .values({
        id,
        project_id: Project.ID.global,
        parent_id: parent,
        slug: id,
        directory: AbsolutePath.make("/project"),
        title: id,
        version: "test",
        agent: "build",
        ...(model ? { model } : {}),
        permission: [{ action: "*", resource: "*", effect: "allow" }],
      } as never)
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
  return { permission: yield* Permission.Service, guard: yield* Guard.Service }
})

const shell = (command: string, sessionID = chat, machine?: string) => ({
  sessionID,
  action: "shell",
  resources: [command],
  facts: {
    shell: { command, program: "bash", folder: "/project", ...(machine ? { machine } : {}) },
    why: "to tidy up",
  },
})
const push = "git push --force origin main"
const tool = (name: string, marks: { readOnly?: boolean; destructive?: boolean } = {}, server = "mail") => ({
  sessionID: chat,
  action: `${server}_${name}`,
  resources: ["*"],
  facts: { connector: { server, tool: name, ...marks } },
})
const setting = (before = "Claude Opus 5.5", after = "DeepSeek V4.1"): Permission.AssertInput => ({
  sessionID: chat,
  action: "openrho_settings",
  resources: ["main_model"],
  facts: { setting: { name: "Main model", before, after } },
})

const effect = (input: Permission.AssertInput) =>
  Permission.Service.use((permission) => permission.ask(input)).pipe(
    Effect.tap((result) =>
      result.effect === "ask"
        ? Permission.Service.use((permission) => permission.reply({ requestID: result.id, reply: "reject" }))
        : Effect.void,
    ),
    Effect.map((result) => result.effect),
  )

const answered = (input: Permission.AssertInput, reply: Permission.Reply, answer?: Guard.Answer) =>
  Effect.gen(function* () {
    const permission = yield* Permission.Service
    const fiber = yield* permission.assert(input).pipe(Effect.forkChild)
    yield* Effect.yieldNow
    let request = (yield* permission.list())[0]
    for (let turn = 0; !request && turn < 200; turn++) {
      yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))
      request = (yield* permission.list())[0]
    }
    if (!request) throw new Error("nothing was asked")
    yield* permission.reply({ requestID: request.id, reply, answer })
    return { request, exit: yield* Fiber.await(fiber) }
  })

describe("the guard", () => {
  it.effect("asks for a big thing although every rule allows it, and says what and why", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(shell("ls -la"))).toBe("allow")
      expect(yield* effect(shell("npm test"))).toBe("allow")
      const { request, exit } = yield* answered(shell(push), "reject")
      expect(Exit.isFailure(exit)).toBe(true)
      expect(request.save).toBeUndefined()
      expect(request.metadata?.required).toBe(true)
      expect(request.metadata?.guard).toMatchObject({
        mode: "big",
        command: push,
        why: "to tidy up",
        folder: "/project",
      })
      expect(request.message).toStartWith("The agent wants to ")
    }),
  )

  // The words at Add for a connector whose row reads "Reads": it reads by itself and asks before it changes anything.
  it.effect("out of the box a connector reads unasked and asks before a change, marked or not", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(tool("list_invoices", { readOnly: true }, "stripe"))).toBe("allow")
      expect(yield* effect(tool("create_customer", { readOnly: false }, "stripe"))).toBe("ask")
      expect(yield* effect(tool("update_issue", {}, "linear"))).toBe("ask")
      expect(yield* effect(tool("get_and_resolve_issue", {}, "sentry"))).toBe("ask")
    }),
  )

  it.effect("asks before every change in 'Ask me first', and never for reading", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ choice: { mode: "ask" } })
      expect(yield* effect(shell("ls -la | grep x"))).toBe("allow")
      expect(yield* effect(shell("npm test"))).toBe("ask")
      expect(yield* effect({ sessionID: chat, action: "edit", resources: ["a.txt"] })).toBe("ask")
      expect(yield* effect({ sessionID: chat, action: "read", resources: ["a.txt"] })).toBe("allow")
      expect(yield* effect(tool("find_mail", { readOnly: true }))).toBe("allow")
      yield* answered(shell("npm test"), "always", { scope: "chat" })
      expect(yield* effect(shell("npm test -- --watch=false"))).toBe("allow")
      expect(yield* effect(shell("npm install left-pad"))).toBe("ask")
    }),
  )

  it.effect("a yes in this chat holds for its helpers and nowhere else", () =>
    Effect.gen(function* () {
      yield* setup
      yield* answered(shell(push, helper), "always", { scope: "chat" })
      expect(yield* effect(shell(push))).toBe("allow")
      expect(yield* effect(shell(push, helper))).toBe("allow")
      expect(yield* effect(shell(push, other))).toBe("ask")
      expect(yield* effect(shell("git push --force origin live"))).toBe("ask")
    }),
  )

  it.effect("once is once, and an old app's Always is this chat", () =>
    Effect.gen(function* () {
      yield* setup
      const once = yield* answered(shell(push), "once")
      expect(Exit.isSuccess(once.exit)).toBe(true)
      expect(yield* effect(shell(push))).toBe("ask")
      yield* answered(shell(push), "always")
      expect(yield* effect(shell(push))).toBe("allow")
      expect(yield* effect(shell(push, other))).toBe("ask")
    }),
  )

  it.effect("what is never allowed for good stays with the chat, and a yes can be taken back", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* answered(shell("rm -rf /project"), "always", { scope: "everywhere" })
      const [grant] = yield* guard.grants()
      expect(grant.scope).toBe("chat")
      expect(yield* effect(shell("rm -rf /project", other))).toBe("ask")
      yield* guard.revoke(grant.id)
      expect(yield* effect(shell("rm -rf /project"))).toBe("ask")
    }),
  )

  it.effect("look only on another computer refuses everything that is not a known look", () =>
    Effect.gen(function* () {
      yield* setup
      yield* answered(shell("ls /srv", chat, "shop-server"), "always", { scope: "chat", level: "look" })
      expect(yield* effect(shell("cat /srv/app.log", chat, "shop-server"))).toBe("allow")
      expect(yield* effect(shell("ls /srv", chat, "other-server"))).toBe("ask")
      for (const command of [
        "ls /srv | sh",
        "ls; id",
        "ls && id",
        "ls $(id)",
        "ls > a",
        "sudo ls",
        "systemctl restart shop",
        "whatever",
      ])
        expect(yield* effect(shell(command, chat, "shop-server"))).toBe("ask")
      const looked = yield* answered(shell("systemctl restart shop", chat, "shop-server"), "always", {
        scope: "chat",
        level: "look",
      })
      expect(Exit.isFailure(looked.exit)).toBe(true)
      expect(yield* effect(shell("systemctl restart shop", chat, "shop-server"))).toBe("ask")
    }),
  )

  it.effect("a live server is asked again although it was allowed before", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const restart = shell("systemctl restart shop", chat, "shop-server")
      yield* answered(restart, "always", { scope: "server", level: "change" })
      expect(yield* effect(restart)).toBe("allow")
      yield* guard.live("shop-server", true)
      expect(yield* effect(restart)).toBe("ask")
      expect(yield* effect(shell("ls /srv", chat, "shop-server"))).toBe("allow")
    }),
  )

  it.effect("connectors: looking is free, writing asks, a yes to one is not a yes to sending", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(tool("list_mail", { readOnly: true }))).toBe("allow")
      expect(yield* effect(tool("label_mail"))).toBe("ask")
      expect(yield* effect(tool("send_mail", { readOnly: true }))).toBe("ask")
      yield* answered(tool("label_mail"), "always", { scope: "connector" })
      expect(yield* effect(tool("archive_mail"))).toBe("allow")
      expect(yield* effect(tool("send_mail"))).toBe("ask")
      expect(yield* effect(tool("delete_mail"))).toBe("ask")
      expect(yield* effect(tool("label_mail", {}, "notes"))).toBe("ask")
    }),
  )

  it.effect("a call that asks every time offers no lasting yes, and another card's yes does not answer it", () =>
    Effect.gen(function* () {
      const { permission } = yield* setup
      const send = { ...tool("send_mail"), required: "It can send" }
      const waiting = yield* permission.ask(send)
      expect((yield* permission.get(waiting.id))?.metadata?.guard).toMatchObject({
        always: [],
        findings: [{ always: [] }],
      })
      yield* permission.reply({
        requestID: (yield* permission.ask(tool("send_mail"))).id,
        reply: "always",
        answer: { scope: "everywhere" },
      })
      expect((yield* permission.list()).map((item) => item.id)).toEqual([waiting.id])
      expect(yield* effect(send)).toBe("ask")
    }),
  )

  it.effect("asks for a change of an OpenRho setting, in 'big' and 'ask', and not in 'Just go'", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      expect(yield* effect(setting())).toBe("ask")
      const asked = yield* answered(setting(), "reject")
      expect(Exit.isFailure(asked.exit)).toBe(true)
      expect(asked.request.metadata?.guard).toMatchObject({
        mode: "big",
        findings: [
          {
            kind: "system",
            say: "change.file",
            target: "Main model from Claude Opus 5.5 to DeepSeek V4.1",
            always: [],
          },
        ],
      })
      // A yes for this chat is a yes to that change alone.
      yield* answered(setting(), "always", { scope: "chat" })
      expect(yield* effect(setting())).toBe("allow")
      expect(yield* effect(setting("DeepSeek V4.1", "Claude Opus 5.5"))).toBe("ask")
      yield* guard.choose({ choice: { mode: "ask" } })
      expect(yield* effect(setting("DeepSeek V4.1", "Claude Opus 5.5"))).toBe("ask")
      yield* guard.choose({ choice: { mode: "go" } })
      expect(yield* effect(setting())).toBe("allow")
    }),
  )

  it.effect(
    "a connector allowed on its row works unasked, sends only after a yes, and asks again once that is taken back",
    () =>
      Effect.gen(function* () {
        const { guard } = yield* setup
        yield* guard.connector("mail", true)
        expect(yield* effect(tool("label_mail"))).toBe("allow")
        expect(yield* effect(tool("send_mail"))).toBe("ask")
        expect(yield* effect(tool("label_mail", {}, "mail-two"))).toBe("ask")
        yield* answered(tool("send_mail"), "always", { scope: "everywhere" })
        expect(yield* effect(tool("send_mail"))).toBe("allow")
        yield* guard.connector("mail", false)
        expect(yield* effect(tool("label_mail"))).toBe("ask")
        expect(yield* effect(tool("send_mail"))).toBe("ask")
        expect(yield* guard.grants()).toEqual([])
      }),
  )

  it.effect("a call that asks every time wins over a connector allowed on its row, also under Just go", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.connector("mail", true)
      const run = { ...tool("run_action"), required: "It can send" }
      expect(yield* effect(tool("run_action"))).toBe("allow")
      expect(yield* effect(run)).toBe("ask")
      yield* guard.choose({ choice: { mode: "go" } })
      expect(yield* effect(run)).toBe("ask")
    }),
  )

  // Words inside a chat can steer a model: what it then does to another chat takes the person's own yes.
  it.effect("'Just go' does not cover writing to another chat or stopping it", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ choice: { mode: "go" } })
      expect(yield* effect({ sessionID: chat, action: "chat", resources: ["ses_other"] })).toBe("ask")
      expect(yield* effect({ sessionID: chat, action: "read", resources: ["src/index.ts"] })).toBe("allow")
    }),
  )

  it.effect("a lasting yes to one chat is not a yes to another", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ choice: { mode: "go" } })
      const write = (to: string) => ({ sessionID: chat, action: "chat", resources: [to], save: [to] })
      yield* answered(write("ses_other"), "always")
      expect(yield* effect(write("ses_other"))).toBe("allow")
      expect(yield* effect(write("ses_remote"))).toBe("ask")
    }),
  )

  it.effect("'Just go' does not let an agent ring who never had a yes", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ choice: { mode: "go" } })
      const ring = { sessionID: chat, action: "call", resources: ["build"] }
      expect(yield* effect(ring)).toBe("ask")
    }),
  )

  // finish-5's H2: under "Ask me first" one yes must stay with the one agent it was given to.
  it.effect("'Ask me first': a lasting yes to one agent's ring lets no other ring", () =>
    Effect.gen(function* () {
      const { permission, guard } = yield* setup
      yield* guard.choose({ choice: { mode: "ask" } })
      const ring = (who: string) => ({ sessionID: chat, action: "call", resources: [who], save: [who] })
      const first = yield* permission.ask(ring("build"))
      expect(first.effect).toBe("ask")
      yield* permission.reply({ requestID: first.id, reply: "always" })
      expect(yield* effect(ring("build"))).toBe("allow")
      expect(yield* effect(ring("codex"))).toBe("ask")
    }),
  )

  it.effect("'Just go' for an hour ends by itself; without an end it still asks for the few big ones", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ choice: { mode: "go", until: 60 * 60_000 } })
      expect(yield* effect(shell(push))).toBe("allow")
      expect(yield* effect(shell("rm -rf /project"))).toBe("allow")
      yield* TestClock.adjust("61 minutes")
      expect((yield* guard.state()).now.mode).toBe("big")
      expect(yield* effect(shell(push))).toBe("ask")
      // What was chosen before the hour holds again after it, also when the hour was made longer.
      yield* guard.choose({ choice: { mode: "ask" } })
      yield* guard.choose({ choice: { mode: "go", until: 120 * 60_000 } })
      yield* guard.choose({ choice: { mode: "go", until: 180 * 60_000 } })
      expect((yield* guard.state()).now.mode).toBe("go")
      yield* TestClock.adjust("130 minutes")
      expect((yield* guard.state()).now.mode).toBe("ask")
      yield* guard.choose({ choice: { mode: "go" } })
      expect(yield* effect(shell(push))).toBe("allow")
      expect(yield* effect(shell("rm -rf /project"))).toBe("ask")
      expect(yield* effect(tool("send_mail"))).toBe("ask")
      yield* guard.choose({ choice: { mode: "go", allow: ["send"] } })
      expect(yield* effect(tool("send_mail"))).toBe("allow")
      expect(yield* effect(tool("buy_ticket"))).toBe("ask")
    }),
  )

  it.effect("a chat's own choice stays its own", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      expect(yield* guard.state(chat)).toEqual({ now: { mode: "big" }, from: "everything", chosen: false })
      yield* guard.choose({ sessionID: chat, choice: { mode: "go" } })
      expect(yield* effect(shell("rm -rf /project", helper))).toBe("allow")
      expect(yield* effect(shell("rm -rf /project", other))).toBe("ask")
      yield* guard.choose({ sessionID: chat })
      expect((yield* guard.state(chat)).from).toBe("everything")
    }),
  )

  it.effect("'Just go' does not answer for what goes on later with nobody there", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "go" } })
      expect(yield* effect(tool("label_mail"))).toBe("allow")
      expect(yield* effect({ ...tool("label_mail"), later: true })).toBe("ask")
    }),
  )

  it.effect("a run whose rules were settled before is still asked about", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const permission = yield* Permission.Service
      expect(yield* permission.free(shell("rm -rf /project"))).toBe(false)
      expect(yield* permission.free(shell("git status"))).toBe(true)
      yield* guard.choose({ sessionID: chat, choice: { mode: "go" } })
      expect(yield* permission.free(shell("rm -rf /project"))).toBe(true)
    }),
  )

  it.effect("nobody there: a big thing does not happen, a connector allowed beforehand does", () =>
    Effect.gen(function* () {
      yield* setup
      const alone = Effect.provideService(Permission.Unattended, [
        { action: "*", resource: "*", effect: "deny" as const },
        { action: "mail_label_mail", resource: "*", effect: "allow" as const },
      ])
      expect(yield* effect(tool("label_mail")).pipe(alone)).toBe("allow")
      const open = Effect.provideService(Permission.Unattended, [
        { action: "*", resource: "*", effect: "allow" as const },
      ])
      expect(yield* effect(shell(push)).pipe(open)).toBe("deny")
    }),
  )
})

describe("what was asked and answered", () => {
  it.effect("keeps what was asked and what the person said, newest first", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* answered(shell(push), "always", { scope: "chat" })
      yield* TestClock.adjust("1 second")
      yield* answered(shell("rm -rf /project"), "reject")

      const history = yield* guard.history()
      expect(history).toHaveLength(2)
      expect(history[0]).toMatchObject({ reply: "reject", folder: "/project" })
      expect(history[0]?.findings[0]).toMatchObject({ kind: "wipe" })
      expect(history[1]).toMatchObject({ reply: "always", scope: "chat" })
      expect(history[1]?.findings[0]).toMatchObject({ kind: "publish", say: "publish.force" })
      // The record is kept for good, so it never holds the words of a command: a command can hold a key.
      expect(JSON.stringify(history)).not.toInclude(push)
    }),
  )

  it.effect("a record never holds a command's words, whatever the question carried", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const secret = "sk-live-1234567890"
      const question: Guard.Question = {
        mode: "big",
        findings: [
          {
            kind: "send",
            say: "send.web",
            title: "send something to https://x.test",
            target: "https://x.test",
            undo: "no",
            key: "send:https://x.test",
            allows: `curl -H 'Authorization: Bearer ${secret}' https://x.test`,
            always: [],
          },
        ],
        always: [],
        command: `curl -H 'Authorization: Bearer ${secret}' https://x.test`,
        folder: "/project",
        asked: 1,
      }

      yield* guard.record({ chat: { root: chat, folder: "/project" }, question, reply: "once" })

      const history = yield* guard.history()
      expect(history[0]?.findings[0]).toMatchObject({ kind: "send", say: "send.web", target: "x.test" })
      expect(JSON.stringify(history)).not.toInclude(secret)
    }),
  )

  it.effect("a one-off command's words are not kept in the record", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
      const secret = "sk-live-1234567890"
      yield* answered(shell(`echo ${secret} > /project/notes.txt`), "once")

      const history = yield* guard.history()
      expect(history[0]?.findings[0]).toMatchObject({ kind: "change", say: "change.command" })
      expect(JSON.stringify(history)).not.toInclude(secret)
    }),
  )

  it.effect("a command kept as an administrator's words is not kept either", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const secret = "sk-live-1234567890"
      const question: Guard.Question = {
        mode: "big",
        findings: [
          {
            kind: "system",
            say: "system.admin",
            title: "work as an administrator",
            target: `sudo -u root sh -c 'echo ${secret}'`,
            undo: "unknown",
            key: "system:admin",
            allows: "sudo as an administrator",
            always: [],
          },
        ],
        always: [],
        folder: "/project",
        asked: 1,
      }

      yield* guard.record({ chat: { root: chat, folder: "/project" }, question, reply: "once" })

      const history = yield* guard.history()
      expect(history[0]?.findings[0]?.target).toBeUndefined()
      expect(JSON.stringify(history)).not.toInclude(secret)
    }),
  )

  it.effect("a web address is kept as its site, not its token", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
      const secret = "whsec-1234567890"
      yield* answered(shell(`curl -X POST "https://$HOOK/pay?token=${secret}"`), "once")

      const history = yield* guard.history()
      expect(history[0]?.findings[0]?.target).toBe("$HOOK")
      expect(JSON.stringify(history)).not.toInclude(secret)
    }),
  )

  it.effect("an address inside a longer name is kept as its site", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const question: Guard.Question = {
        mode: "big",
        findings: [
          {
            kind: "wipe",
            say: "wipe",
            title: "wipe the database postgres://sam:sk-live-1234567890@h/db",
            target: "the database postgres://sam:sk-live-1234567890@h/db",
            undo: "no",
            key: "wipe:the database postgres://sam:sk-live-1234567890@h/db",
            allows: "the database postgres://sam:sk-live-1234567890@h/db",
            always: [],
          },
        ],
        always: [],
        folder: "/project",
        asked: 1,
      }

      yield* guard.record({ chat: { root: chat, folder: "/project" }, question, reply: "once" })

      const history = yield* guard.history()
      expect(history[0]?.findings[0]).toMatchObject({
        kind: "wipe",
        title: "wipe the database h",
        target: "the database h",
      })
    }),
  )

  // Every command goes through the real judge, as an agent's would. The record is kept and answered, so no word of
  // a command stays in it: a command can hold a key.
  for (const [command, secret] of [
    ["net user sam Passw0rd-1234 /add", "Passw0rd-1234"],
    ["rho auth login --key sk-live-1234567890", "sk-live-1234567890"],
    ["openrho run 'the pin of my card is 4711'", "4711"],
    ["echo sk-live-1234567890 | mail -s sk-live-1234567890 sam@x.test", "sk-live-1234567890"],
    [
      'powershell -c "Get-ChildItem C:/x | Remove-Item -Recurse; Set-Content a.txt sk-live-1234567890"',
      "sk-live-1234567890",
    ],
    ["[IO.Directory]::Delete('C:/sk-live-1234567890', $true)", "sk-live-1234567890"],
    ["systemctl enable --now tunnel@sk-live-1234567890", "sk-live-1234567890"],
    ["crontab -l | { cat; echo sk-live-1234567890; } | crontab -", "sk-live-1234567890"],
    ["reg add HKCU/x /v key /d sk-live-1234567890", "sk-live-1234567890"],
    ["sysctl -w kernel.x=sk-live-1234567890", "sk-live-1234567890"],
    ["gsettings set org.x password sk-live-1234567890", "sk-live-1234567890"],
    ["curl -X POST -d a=1 'sam:sk-live-1234567890@x.test/pay'", "sk-live-1234567890"],
    ["git push https://sam:sk-live-1234567890@x.test/a.git main", "sk-live-1234567890"],
    ["dropdb postgres://sam:sk-live-1234567890@h/db", "sk-live-1234567890"],
    ["mysqladmin -psk-live-1234567890 drop shop", "sk-live-1234567890"],
    ["doctl compute create sk-live-1234567890", "sk-live-1234567890"],
    ["mkfs.ext4 -L /dev/sk-live-1234567890 /dev/sdb", "sk-live-1234567890"],
  ] as const)
    it.effect(`a command's own words stay out of the record: ${command}`, () =>
      Effect.gen(function* () {
        const { guard } = yield* setup
        yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
        yield* answered(shell(command), "reject")
        expect(JSON.stringify(yield* guard.history())).not.toInclude(secret)
      }),
    )

  it.effect("a program's own label is not kept as a file, a mail or a disk", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
      const secret = "sk-live-1234567890"
      yield* answered(shell(`python -c "import shutil; shutil.rmtree('${secret}')"`), "reject")
      yield* TestClock.adjust("1 second")
      yield* answered(shell(`python -c "import smtplib; smtplib.SMTP('x'); print('${secret}')"`), "reject")
      yield* TestClock.adjust("1 second")
      yield* answered(shell(`mkfs.ext4 -L ${secret} /dev/sdb`), "reject")
      expect(JSON.stringify(yield* guard.history())).not.toInclude(secret)
    }),
  )

  it.effect("money is allowed once only: 'in this chat' saves nothing, for the chat and for its helper", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const refund = tool("create_refund", {}, "stripe")
      const { request, exit } = yield* answered(refund, "always", { scope: "chat" })
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(request.metadata?.guard).toMatchObject({ findings: [{ kind: "money" }], always: [] })
      expect(yield* guard.grants()).toEqual([])
      expect(yield* effect(refund)).toBe("ask")
      yield* answered(refund, "always")
      expect(yield* effect({ ...refund, sessionID: helper })).toBe("ask")
      // Anything that is not money keeps "in this chat".
      yield* answered(tool("update_issue", {}, "linear"), "always", { scope: "chat" })
      expect(yield* effect(tool("update_issue", {}, "linear"))).toBe("allow")
    }),
  )

  it.effect("a transfer of money is money; a transfer of anything else is not called that", () =>
    Effect.gen(function* () {
      yield* setup
      const kind = (name: string) =>
        answered(tool(name, {}, "bank"), "reject").pipe(
          Effect.map(({ request }) => (request.metadata?.guard as Guard.Question).findings[0]?.kind),
        )
      for (const name of [
        "transfer_money",
        "create_transfer",
        "wire_transfer",
        "send_money",
        "withdraw_funds",
        "donate",
        "convert_currency",
      ])
        expect([name, yield* kind(name)]).toEqual([name, "money"])
      for (const name of ["transfer_file", "transfer_repository", "transfer_call", "withdraw_application"])
        expect([name, yield* kind(name)]).toEqual([name, "connector"])
      expect(yield* effect(tool("list_transfers", { readOnly: true }, "bank"))).toBe("allow")
    }),
  )

  it.effect("a yes for money saved before this rule is not used and not listed", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const memory = yield* GuardMemory.Service
      // As the store holds it.
      const old = {
        id: "grt_old",
        key: "money:stripe: create_refund",
        kind: "money",
        allows: "stripe: create_refund",
        scope: "chat",
        sessionID: chat,
        created: 1,
      }
      yield* memory.set("guard:grant:grt_old", old)
      expect(yield* guard.grants()).toEqual([])
      expect(yield* effect(tool("create_refund", {}, "stripe"))).toBe("ask")
    }),
  )

  it.effect("Stripe's own connector: a yes for its one write tool never reaches a refund", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const write = (operation: string) => ({
        sessionID: chat,
        action: "stripe_stripe_api_write",
        resources: ["*"],
        facts: {
          connector: McpTool.connectorFacts({ server: "stripe", name: "stripe_api_write" } as never, {
            stripe_api_operation_id: operation,
            parameters: { charge: "ch_1", amount: 1200 },
          }),
        },
      })
      yield* answered(write("PostCustomers"), "always", { scope: "chat" })
      const { request } = yield* answered(write("PostRefunds"), "always", { scope: "chat" })
      expect(request.metadata?.guard).toMatchObject({ findings: [{ kind: "money", target: "stripe: PostRefunds" }] })
      expect(yield* effect(write("PostRefunds"))).toBe("ask")
      expect(yield* effect(write("PostCustomers"))).toBe("allow")
      expect((yield* guard.grants()).map((grant) => grant.kind)).toEqual(["connector"])
      for (const operation of ["PostPayouts", "PostTransfers", "PostSubscriptions", "PostPaymentIntentsIntentConfirm"])
        expect([operation, yield* effect(write(operation))]).toEqual([operation, "ask"])
    }),
  )

  it.effect("GitHub's issue_write 'create' keeps 'in this chat', and an automation allowed to use it still runs", () =>
    Effect.gen(function* () {
      yield* setup
      const issue = {
        sessionID: chat,
        action: "github_issue_write",
        resources: ["*"],
        facts: {
          connector: McpTool.connectorFacts({ server: "github", name: "issue_write" } as never, { method: "create" }),
        },
      }
      const alone = Effect.provideService(Permission.Unattended, [
        { action: "*", resource: "*", effect: "deny" as const },
        { action: "github_issue_write", resource: "*", effect: "allow" as const },
      ])
      expect(yield* effect(issue).pipe(alone)).toBe("allow")
      yield* answered(issue, "always", { scope: "chat" })
      expect(yield* effect(issue)).toBe("allow")
    }),
  )

  it.effect("PostRefunds stays money beside any one other field, before it and after it", () =>
    Effect.gen(function* () {
      yield* setup
      const long = "a".repeat(200)
      const refund = { stripe_api_operation_id: "PostRefunds" }
      const kind = (name: string, input: unknown) =>
        answered(
          {
            sessionID: chat,
            action: `x_${name}`,
            resources: ["*"],
            facts: { connector: McpTool.connectorFacts({ server: "x", name } as never, input) },
          },
          "reject",
        ).pipe(Effect.map(({ request }) => (request.metadata?.guard as Guard.Question).findings[0]?.kind))
      const others: Record<string, string>[] = [
        { method: "GET" },
        { http_method: "head" },
        { delivery_method: "get" },
        { action: "list" },
        { path: "/v1/customers" },
        { resource: "customers" },
        { service: "search" },
        { endpoint: "/v1/customers" },
        { url: "https://api.stripe.com/v1/customers" },
        { note: long },
        { operation: long },
      ]
      for (const other of others)
        for (const name of ["stripe_api_write", "stripe_write"])
          for (const input of [
            { ...refund, ...other },
            { ...other, ...refund },
          ])
            expect([name, input, yield* kind(name, input)]).toEqual([name, input, "money"])
      // The same from the address, where the call really goes.
      for (const input of [
        { method: "POST", url: "https://api.stripe.com/v1/refunds", resource: "customers" },
        { method: "POST", uri: "/v1/refunds#x", resource: "customers" },
        { method: "POST", path: `/v1/refunds?${long}`, resource: "customers" },
      ])
        expect([input, yield* kind("api_request", input)]).toEqual([input, "money"])
      expect(yield* kind("api_request", { method: "POST", path: `/v1/${long}`, resource: "customers" })).toBe("money")
      // GET still calms where the call goes.
      expect(yield* kind("api_request", { method: "GET", url: "https://api.stripe.com/v1/refunds" })).toBe("connector")
    }),
  )

  it.effect("a general writing tool: missing or unreadable counts as money, plainly something else stays", () =>
    Effect.gen(function* () {
      yield* setup
      const call = (name: string, input: unknown, marks: { readOnly?: boolean } = {}) =>
        effect({
          sessionID: chat,
          action: `x_${name}`,
          resources: ["*"],
          facts: {
            connector: McpTool.connectorFacts(
              { server: "x", name, annotations: { readOnlyHint: marks.readOnly } } as never,
              input,
            ),
          },
        })
      const kind = (name: string, input: unknown) =>
        answered(
          {
            sessionID: chat,
            action: `x_${name}`,
            resources: ["*"],
            facts: { connector: McpTool.connectorFacts({ server: "x", name } as never, input) },
          },
          "reject",
        ).pipe(Effect.map(({ request }) => (request.metadata?.guard as Guard.Question).findings[0]?.kind))
      const cases = [
        // missing
        ["stripe_api_write", { parameters: {} }, "money"],
        ["graphql", { query: "mutation { x }" }, "money"],
        ["http_request", {}, "money"],
        ["execute", { anything: 1 }, "money"],
        // not understood
        ["stripe_api_write", { stripe_api_operation_id: "op_4f2a" }, "money"],
        ["api_request", { method: "POST" }, "money"],
        ["manage", { action: "create" }, "money"],
        ["stripe_api_write", { operation: "x".repeat(200) }, "money"],
        // plainly something else
        ["stripe_api_write", { stripe_api_operation_id: "PostCustomers" }, "connector"],
        ["api_request", { method: "PATCH", path: "/customers/cus_1" }, "connector"],
        ["COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }] }, "connector"],
        ["create_pull_request", { title: "Fix" }, "connector"],
        ["write_file", { path: "/home/sam/orders.csv" }, "connector"],
        // one reading word in the tool's name switches nothing off, plurals count, service and resource are read
        ["status_api", { operation: "PostRefunds" }, "money"],
        ["check_and_apply", { action: "refund" }, "money"],
        ["create_refunds", {}, "money"],
        ["create_payouts", {}, "money"],
        ["billing", { resource: "subscriptions", action: "create" }, "money"],
        ["api_request", { service: "refunds", method: "POST" }, "money"],
        ["get_logs", { service: "payment-api" }, "connector"],
        [
          "COMPOSIO_MULTI_EXECUTE_TOOL",
          { tools: [{ tool_slug: "SHOPIFY_LIST_ORDERS" }, { tool_slug: "STRIPE_CREATE_REFUND" }] },
          "money",
        ],
        [
          "COMPOSIO_MULTI_EXECUTE_TOOL",
          { tools: [{ tool_slug: "SHOPIFY_LIST_ORDERS" }, { tool_slug: "GMAIL_SEND_EMAIL" }] },
          "connector",
        ],
        // an unreadable operation in a tool made for one thing: its name says what it is
        ["issue_write", { method: "create" }, "connector"],
        ["payments_write", { method: "create" }, "money"],
        ["manage_event", { action: "create" }, "connector"],
        ["calendar", { action: "update" }, "connector"],
        ["sub_issue_write", { method: "add" }, "connector"],
        ["stripe_api_write", { stripe_api_operation_id: "PostRefunds", action: "list" }, "money"],
        ["stripe_api_write", { stripe_api_operation_id: "PostCreditNotes" }, "money"],
        // GET calms only where the call goes, never what it is told to do
        ["stripe_api_write", { stripe_api_operation_id: "PostRefunds", method: "GET" }, "money"],
        ["stripe_api_write", { stripe_api_operation_id: "PostRefunds", delivery_method: "get" }, "money"],
        ["api_request", { delivery_method: "get", method: "POST", path: "/v1/refunds" }, "money"],
        ["api_request", { action: "refund", method: "GET" }, "money"],
        ["COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "STRIPE_CREATE_REFUND", method: "GET" }] }, "money"],
        ["api_request", { method: "POST", path: `/v1/refunds?x=${"a".repeat(200)}` }, "money"],
        ["create_credit_note", {}, "money"],
        // money in any field wins; only GET or HEAD, or an operation that begins with a reading word, calms
        ["api_request", { method: "POST", path: "/v1/refunds?get=1" }, "money"],
        ["stripe_api_write", { action: "list", stripe_api_operation_id: "PostRefunds" }, "money"],
        ["api_request", { method: "GET", path: "/v1/refunds" }, "connector"],
        ["api_request", { method: "head", path: "/v1/charges" }, "connector"],
        // money, plainly
        [
          "COMPOSIO_MULTI_EXECUTE_TOOL",
          { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }, { tool_slug: "STRIPE_CREATE_REFUND" }] },
          "money",
        ],
        ["stripe_api_write", { stripe_api_operation_id: "PostInvoicesInvoicePay" }, "money"],
      ] as const
      for (const [name, input, wanted] of cases)
        expect([name, input, yield* kind(name, input)]).toEqual([name, input, wanted])
      expect(yield* call("stripe_api_read", { stripe_api_operation_id: "GetRefunds" }, { readOnly: true })).toBe(
        "allow",
      )
    }),
  )

  test("an operation is read from the input, and a file's path is none", () => {
    const facts = (input: unknown) => McpTool.connectorFacts({ server: "s", name: "t" } as never, input).operation
    expect(facts({ operationId: "PostRefunds" })).toBe("PostRefunds")
    expect(facts({ method: "POST", path: "/v1/charges?key=abc" })).toBe("POST;~/v1/charges")
    expect(facts({ path: "/home/sam/orders.csv" })).toBeUndefined()
    expect(facts({ text: "please refund me" })).toBeUndefined()
  })

  it.effect("says which disk and which shop it was about", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* answered(shell("mkfs.ext4 -t ext4 /dev/sdb"), "reject")
      yield* TestClock.adjust("1 second")
      yield* answered(shell("stripe charges create"), "reject")

      const history = yield* guard.history()
      expect(history[0]?.findings[0]).toMatchObject({ say: "money", target: "Stripe" })
      expect(history[1]?.findings[0]).toMatchObject({ say: "wipe", target: "/dev/sdb" })
    }),
  )

  it.effect("a deleted chat takes its answers along, also the one its last question got", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const { db } = yield* Database.Service
      const bus = yield* Bus.Service
      yield* answered(shell(push), "reject")
      yield* TestClock.adjust("1 second")
      yield* answered(shell(push, other), "reject")
      yield* guard.tell(chat, "mistral")

      yield* bus.publish(SessionEvent.Deleted, { sessionID: chat })
      yield* db.delete(SessionTable).where(eq(SessionTable.id, chat)).run().pipe(Effect.orDie)
      for (let turn = 0; (yield* guard.history()).length > 1 && turn < 200; turn++)
        yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))
      expect(yield* guard.history()).toHaveLength(1)
      expect(guard.told(chat, "mistral")).toBe(false)

      // The question still open when the chat went is answered with a no after it.
      const question: Guard.Question = { mode: "big", findings: [], always: [], folder: "/project", asked: 1 }
      yield* guard.record({ chat: { root: chat, folder: "/project" }, question, reply: "reject" })
      expect(yield* guard.history()).toHaveLength(1)
    }),
  )

  it.effect("keeps the last two hundred and lets the oldest go", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const question: Guard.Question = {
        mode: "big",
        findings: [
          {
            kind: "delete",
            say: "delete.many",
            title: "delete many files",
            target: "/project/out",
            undo: "no",
            key: "delete:/project/out",
            allows: "rm -rf /project/out",
            always: [],
          },
        ],
        always: [],
        folder: "/project",
        asked: 1,
      }

      for (let index = 0; index < 205; index++) {
        yield* TestClock.adjust("1 second")
        yield* guard.record({
          chat: { root: chat, folder: "/project" },
          question: { ...question, asked: index },
          reply: "once",
        })
      }

      const history = yield* guard.history()
      expect(history).toHaveLength(200)
      expect(history[0]?.asked).toBe(204)
      expect(history.at(-1)?.asked).toBe(5)
    }),
  )
})

describe("private things leaving", () => {
  const mail = (sessionID = remote) => ({
    sessionID,
    action: "mail_list_mail",
    resources: ["*"],
    facts: { connector: { server: "mail", tool: "list_mail", readOnly: true } },
  })

  it.effect("the first mail in a chat says whose model reads it, and asks nothing after", () =>
    Effect.gen(function* () {
      yield* setup
      // The chat's own model is a maker's, so what it reads leaves this computer.
      const sessions = yield* SessionStore.Service
      expect(String((yield* sessions.get(remote))?.model?.providerID)).toBe("mistral")
      const first = yield* answered(mail(), "once")
      expect(first.request.metadata?.guard).toMatchObject({
        private: { what: "mail", target: "mail", provider: "mistral", model: "mistral-medium" },
      })
      expect(Exit.isSuccess(first.exit)).toBe(true)
      expect(yield* effect(mail())).toBe("allow")
    }),
  )

  it.effect("a yes for one maker is asked again when the chat's model changes to another", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const first = yield* answered(mail(), "once")
      expect(first.request.metadata?.guard).toMatchObject({ private: { provider: "mistral" } })
      expect(guard.told(remote, "mistral")).toBe(true)
      // The person switches the chat to another maker's model: the yes was for the first maker, not this one.
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ model: { id: "gpt-4o", providerID: "openai" } })
        .where(eq(SessionTable.id, remote))
        .run()
        .pipe(Effect.orDie)
      const second = yield* answered(mail(), "once")
      expect(second.request.metadata?.guard).toMatchObject({ private: { provider: "openai" } })
      expect(guard.told(remote, "openai")).toBe(true)
    }),
  )

  it.effect("a model on this computer reads it nowhere else, so nothing is asked", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(mail(home))).toBe("allow")
      // The same mail through a maker's model is a question.
      expect(yield* effect(mail(remote))).toBe("ask")
    }),
  )

  it.effect("a helper on a maker's model asks although its chat runs on this computer", () =>
    Effect.gen(function* () {
      yield* setup
      const sessions = yield* SessionStore.Service
      expect(String((yield* sessions.get(kid))?.model?.providerID)).toBe("mistral")
      expect(yield* effect(mail(kid))).toBe("ask")
    }),
  )

  it.effect("a helper on this computer is not asked about its chat's maker's model", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(mail(localKid))).toBe("allow")
    }),
  )

  it.effect("a chat whose model is not known asks rather than reading unasked", () =>
    Effect.gen(function* () {
      yield* setup
      expect(yield* effect(mail(bare))).toBe("ask")
    }),
  )

  it.effect("a yes in another chat does not answer the private question here", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.allow({
        chat: { root: other, folder: "/project" },
        question: {
          mode: "big",
          findings: [
            {
              kind: "connector",
              say: "connector.write",
              title: "change something in mail",
              target: "mail",
              undo: "unknown",
              key: "tool:mail:write_mail",
              allows: "mail: write_mail",
              always: ["connector", "everywhere"],
            },
          ],
          always: ["connector", "everywhere"],
          folder: "/project",
          asked: 1,
        },
        answer: { scope: "chat" },
      })
      expect(yield* effect(mail(remote))).toBe("ask")
    }),
  )

  test("a key file being written is not a key file being read", () => {
    const finding: Guard.Finding = {
      kind: "secret",
      say: "secret.write",
      title: "change .env, a key file",
      target: "/project/.env",
      undo: "no",
      key: "secret-write:/project/.env",
      allows: "change /project/.env",
      always: ["folder", "everywhere"],
    }
    expect(GuardPrivate.privateOf({ findings: [finding] })).toBeUndefined()
  })

  it.effect("a key file asks first whose model reads it, and the question comes once", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const key = { sessionID: remote, action: "read", resources: ["/project/.env"] }
      const first = yield* answered(key, "once")
      expect(first.request.metadata?.guard).toMatchObject({ private: { what: "keys" } })
      expect(guard.told(remote, "mistral")).toBe(true)
      // The key file is asked about again, as a key file: the maker's name was said once.
      const second = yield* answered(key, "reject")
      expect(second.request.metadata?.guard).not.toMatchObject({ private: expect.anything() })
    }),
  )

  it.effect("Just go never asks, and neither does a connector the person allowed", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: remote, choice: { mode: "go" } })
      expect(yield* effect(mail())).toBe("allow")
      expect(yield* effect({ sessionID: remote, action: "read", resources: ["/project/.env"] })).toBe("allow")
      yield* guard.choose({ sessionID: remote, choice: { mode: "big" } })
      expect(yield* effect(mail())).toBe("ask")
      yield* guard.allow({
        chat: { root: remote, folder: "/project" },
        question: {
          mode: "big",
          findings: [
            {
              kind: "connector",
              say: "connector.write",
              title: "change something in mail",
              target: "mail",
              undo: "unknown",
              key: "connector:mail:write",
              allows: "mail",
              always: ["connector"],
            },
          ],
          always: ["connector"],
          folder: "/project",
          asked: 1,
        },
        answer: { scope: "connector" },
      })
      expect(yield* effect(mail())).toBe("allow")
    }),
  )

  it.effect("a no leaves it to be asked again next time", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const refused = yield* answered(mail(), "reject")
      expect(Exit.isFailure(refused.exit)).toBe(true)
      expect(guard.told(remote, "mistral")).toBe(false)
      expect(yield* effect(mail())).toBe("ask")
    }),
  )
})

describe("what a rule's own Always keeps", () => {
  it.effect("never a program that could do anything by its name alone", () =>
    Effect.gen(function* () {
      const saved = (command: string) =>
        ShellPermissions.requests({} as never, {
          command,
          program: "/bin/bash",
          target: { absolute: "/project", environment: { local: true, path: posix } } as never,
          policy: Effect.succeed([] as never),
        }).pipe(Effect.map((requests) => requests.find((request) => request.action === "shell")?.save))
      expect(yield* saved("npm test")).toEqual(["npm test *"])
      expect(yield* saved("rm old-1.txt")).toEqual(["rm old-1.txt"])
      expect(yield* saved("ssh shop-live 'cat orders.db'")).toEqual(["ssh shop-live 'cat orders.db'"])
      expect(yield* saved("rm *.txt")).toBeUndefined()
      expect(yield* saved("> orders.db")).toEqual(["> orders.db"])
      expect(yield* saved("git push origin main")).toEqual(["git push origin main"])
    }),
  )
})
