import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Location } from "@openrho/core/location"
import { Permission } from "@openrho/core/permission"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { AbsolutePath } from "@openrho/core/schema"
import { Tool } from "@openrho/core/tool"
import { OpenRhoTools } from "@openrho/core/tool/plugin/openrho"
import { OpenRhoSettings } from "@openrho/core/tool/plugin/openrho-settings"
import { OpenRhoSettingsList } from "@openrho/core/tool/plugin/openrho-settings-list"
import { Credential } from "@openrho/core/credential"
import { Watcher } from "@openrho/core/filesystem/watcher"
import { WellKnown } from "@openrho/core/wellknown"
import { Document, Info, type Entry, type Patch } from "@openrho/schema/config"
import { Session } from "@openrho/core/session"
import { SessionMessage } from "@openrho/schema/session-message"
import { Tool as ToolSchema } from "@openrho/schema/tool"
import { Global } from "@openrho/util/global"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Duration, Effect, Exit, Layer, Schema, Stream } from "effect"
import { emptyCredentialNode, emptyWellknownNode } from "./fixture/config-nodes"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { permissionService } from "./lib/permission"
import { codeModeListings, executeTool, noToolCalls, toolIdentity } from "./lib/tool"
import { PluginTestLayer } from "./plugin/fixture"

const it = testEffect(Layer.empty)

const directory = "/workspace"
const key = "sk-made-up-key-123"

const document = (info: Record<string, unknown>, extra: { path?: string; writable?: boolean } = {}) =>
  new Document({
    type: "document",
    ...(extra.path === undefined ? {} : { path: AbsolutePath.make(extra.path) }),
    ...(extra.writable === undefined ? {} : { writable: extra.writable }),
    info: Schema.decodeUnknownSync(Info)(info),
  })

const general = (info: Record<string, unknown>) => document(info, { path: "/global/openrho.jsonc", writable: true })

const project = (info: Record<string, unknown>) => document(info, { path: path.join(directory, "openrho.jsonc") })

const context = {
  sessionID: Session.ID.make("ses_settings"),
  agent: Agent.ID.make("build"),
  messageID: SessionMessage.ID.make("msg_settings"),
  id: ToolSchema.CallID.make("call_settings"),
  progress: () => Effect.void,
  tool: noToolCalls,
}

const configOf = (entries: readonly Entry[], updates: Patch[] = []) => ({
  entries: () => Effect.succeed([...entries]),
  changes: () => Stream.empty,
  update: (patch: Patch) => Effect.sync(() => void updates.push(patch)),
})

const assertions: Permission.AssertInput[] = []
const allows = () => permissionService({ assert: (input) => Effect.sync(() => void assertions.push(input)) })
const declines = () => permissionService({ assert: () => Effect.die(new Permission.DeclinedError()) })

const knownOf = (
  input: {
    models?: Record<string, { name: string; variants?: readonly string[] }>
    agents?: Record<string, "subagent" | "primary" | "all">
    search?: Record<string, string>
  } = {},
): OpenRhoSettingsList.Known => ({
  models: new Map(
    Object.entries(input.models ?? {}).map(([ref, model]) => [
      ref,
      { name: model.name, variants: model.variants ?? [] },
    ]),
  ),
  agents: new Map(Object.entries(input.agents ?? {}).map(([id, mode]) => [id, { name: id, mode }])),
  search: new Map(Object.entries(input.search ?? {})),
})

const toolOf = (
  config: ReturnType<typeof configOf>,
  permission: Permission.Interface,
  known: OpenRhoSettingsList.Known = knownOf(),
) => OpenRhoSettings.SettingsTool({ config, permission, directory, known: () => Effect.succeed(known) })

const run = (
  input: Record<string, unknown>,
  config: ReturnType<typeof configOf>,
  permission: Permission.Interface,
  known: OpenRhoSettingsList.Known = knownOf(),
) => {
  const tool = toolOf(config, permission, known)

  // The engine hands an answer on only when its schema takes it, so every answer of these tests goes through it too.
  return Effect.result(
    tool
      .execute(input as never, context)
      .pipe(Effect.tap((answer) => Schema.encodeUnknownEffect(tool.output)(answer.output).pipe(Effect.orDie))),
  )
}

describe("openrho_settings", () => {
  it.effect("lists every setting it may change, and never a key from the settings file", () =>
    Effect.gen(function* () {
      const config = configOf([
        general({
          pick_skills: false,
          providers: { acme: { package: "native", settings: { apiKey: key }, headers: { authorization: key } } },
        }),
      ])
      const result = yield* run({}, config, allows())
      expect(result._tag).toBe("Success")
      if (result._tag !== "Success") return
      const settings = result.success.output.settings!
      expect(settings.map((item) => item.name)).toEqual([
        "main_model",
        "main_agent",
        "web_search",
        "time_zone",
        "pick_skills",
        "model_list_updates",
        "title_model",
        "general_model",
        "explore_model",
        "look",
        "sounds",
        "language",
        "voice",
        "notices",
        "permissions",
        "guard",
        "keys",
        "passwords",
        "sign_in",
        "sharing",
      ])
      expect(settings[4]).toMatchObject({
        kind: "engine",
        name: "pick_skills",
        now: "off",
        can: "true or false",
        from: "the general settings",
        where: "Skills, under Places in the side bar",
      })
      expect(settings[4].does).toContain("Choose the skills that fit")
      expect(settings.slice(0, 4)).toMatchObject([
        { name: "main_model", now: "the default", where: "the model picker above a chat" },
        { name: "main_agent", now: "the default", where: "the agent picker above a chat" },
        { name: "web_search", now: "the default", where: "Settings, General, Web search" },
        { name: "time_zone", now: "this computer's own", where: "Automations, the times it shows" },
      ])
      // Nothing a settings file holds comes back, only the values of the settings on the list.
      expect(JSON.stringify(result.success)).not.toContain(key)
      expect(JSON.stringify(result.success)).not.toContain("acme")
      // The window's own settings answer with the page of Settings that changes them.
      expect(settings[9]).toMatchObject({ kind: "window", name: "look", link: "/settings/appearance" })
      // The engine cannot see a setting of the window, so it never says what it is now.
      expect(Object.hasOwn(settings[9], "now")).toBe(false)
      // Looking for words narrows the list; the window's are found too.
      const narrowed = yield* run({ action: "list", about: "notices" }, config, allows())
      expect(narrowed._tag === "Success" && narrowed.success.output.settings!.map((item) => item.name)).toEqual([
        "notices",
      ])
    }),
  )

  it.effect("asks the person before a change, and a no writes nothing", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({ pick_skills: true })], updates)

      const declined = yield* Effect.exit(
        toolOf(config, declines()).execute({ action: "change", name: "pick_skills", value: false } as never, context),
      )
      expect(Exit.isFailure(declined)).toBe(true)
      expect(updates).toEqual([])

      const declinedModel = yield* Effect.exit(
        toolOf(config, declines(), knownOf({ models: { "acme/big": { name: "Big Model" } } })).execute(
          { action: "change", name: "main_model", value: "acme/big" } as never,
          context,
        ),
      )
      expect(Exit.isFailure(declinedModel)).toBe(true)
      expect(updates).toEqual([])

      assertions.length = 0
      const changed = yield* run({ action: "change", name: "pick_skills", value: false }, config, allows())
      expect(changed._tag).toBe("Success")
      if (changed._tag !== "Success") return
      expect(assertions).toMatchObject([
        {
          action: "openrho_settings",
          resources: ["pick_skills"],
          sessionID: context.sessionID,
          facts: { setting: { before: "on", after: "off" } },
        },
      ])
      expect(updates).toEqual([{ pick_skills: false }])
      expect(changed.success.output.changed).toEqual({
        name: "pick_skills",
        before: "on",
        after: "off",
        from: "the general settings",
      })
      expect(changed.success.content).toBe("Changed pick_skills from on to off in the general settings.")
    }),
  )

  it.effect("changes the main model, the main agent, web search and the time zone, each by its own name", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const known = knownOf({
        models: { "acme/big": { name: "Big Model" }, "acme/small": { name: "Small Model" } },
        agents: { build: "primary", explore: "subagent" },
        search: { brave: "Brave" },
      })
      const config = configOf([general({})], updates)
      assertions.length = 0
      const change = (name: string, value: unknown) => run({ action: "change", name, value }, config, allows(), known)

      const model = yield* change("main_model", "acme/small")
      expect(model._tag).toBe("Success")
      if (model._tag !== "Success") return
      expect(model.success.output.changed).toEqual({
        name: "main_model",
        before: "the default",
        after: "Small Model",
        from: "the default",
      })
      expect(model.success.content).toBe("Changed Main model from the default to Small Model in the general settings.")

      yield* change("main_agent", "build")
      yield* change("web_search", { provider: "brave" })
      yield* change("web_search", false)
      yield* change("time_zone", "Europe/Berlin")

      expect(updates).toMatchObject([
        { model: "acme/small" },
        { default_agent: "build" },
        { websearch: { provider: "brave" } },
        { websearch: false },
        { timezone: "Europe/Berlin" },
      ])
      // The card says the setting as a person names it, and the values as they read.
      expect(assertions.map((item) => item.facts?.setting)).toEqual([
        { name: "Main model", before: "the default", after: "Small Model" },
        { name: "Main agent", before: "the default", after: "build" },
        { name: "Web search", before: "the default", after: "Brave" },
        { name: "Web search", before: "the default", after: "off" },
        { name: "Time zone", before: "this computer's own", after: "Europe/Berlin" },
      ])
    }),
  )

  it.effect("reads back what the file holds, and takes each of the four out again with null", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const known = knownOf({
        models: { "acme/big": { name: "Big Model" } },
        agents: { build: "primary" },
        search: { brave: "Brave" },
      })
      const config = configOf(
        [
          general({
            model: "acme/big",
            default_agent: "build",
            websearch: { provider: "brave" },
            timezone: "Europe/Berlin",
          }),
        ],
        updates,
      )
      assertions.length = 0
      const listed = yield* run({ action: "list" }, config, allows(), known)
      expect(listed._tag === "Success" && listed.success.output.settings!.slice(0, 4)).toMatchObject([
        { name: "main_model", now: "Big Model", from: "the general settings" },
        { name: "main_agent", now: "build", from: "the general settings" },
        { name: "web_search", now: "Brave", from: "the general settings" },
        { name: "time_zone", now: "Europe/Berlin", from: "the general settings" },
      ])
      const taken = [
        ["main_model", "Big Model", "the default"],
        ["main_agent", "build", "the default"],
        ["web_search", "Brave", "the default"],
        ["time_zone", "Europe/Berlin", "this computer's own"],
      ] as const
      for (const [name, before, after] of taken) {
        const result = yield* run({ action: "change", name, value: null }, config, allows(), known)
        expect(result._tag).toBe("Success")
        if (result._tag !== "Success") return
        expect(result.success.output.changed).toEqual({ name, before, after, from: "the general settings" })
      }
      expect(updates).toEqual([{ model: null }, { default_agent: null }, { websearch: null }, { timezone: null }])
    }),
  )

  it.effect("refuses a value it cannot be, in plain words, before asking anyone", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({})], updates)
      assertions.length = 0
      const wrong = yield* run({ action: "change", name: "pick_skills", value: "sometimes" }, config, allows())
      expect(wrong._tag === "Failure" && wrong.failure.message).toContain("pick_skills takes true or false.")
      const badModel = yield* run({ action: "change", name: "title_model", value: "openai" }, config, allows())
      expect(badModel._tag === "Failure" && badModel.failure.message).toContain(
        "title_model takes a model as provider/model, or null for the default.",
      )
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("refuses a value that cannot work on this computer before asking anyone", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const known = knownOf({
        models: { "acme/big": { name: "Big Model" } },
        agents: { build: "primary", explore: "subagent" },
        search: { brave: "Brave" },
      })
      const config = configOf([general({})], updates)
      assertions.length = 0
      const refused = [
        ["main_model", "acme/ghost", "This computer does not offer the model acme/ghost."],
        ["main_model", "acme/big#high", "The model acme/big has no high variant."],
        ["main_agent", "ghost", "There is no agent called ghost."],
        ["main_agent", "explore", "explore is a helper, not a main agent."],
        ["web_search", { provider: "ghost" }, "There is no search provider called ghost."],
        ["time_zone", "Mars/Olympus", "Mars/Olympus is not a time zone this computer knows."],
      ] as const
      for (const [name, value, message] of refused) {
        const result = yield* run({ action: "change", name, value }, config, allows(), known)
        expect(result._tag === "Failure" && result.failure.message).toBe(message)
      }
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("answers with the page of Settings for permissions, the guard, keys, passwords, sign-in and sharing", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({})], updates)
      assertions.length = 0
      const answers = {
        permissions:
          "Only the person changes permissions, in Settings, Permissions. Give them this link: /settings/guard",
        guard: "Only the person changes guard, in Settings, Permissions. Give them this link: /settings/guard",
        keys: "Only the person changes keys, in Settings, Providers. Give them this link: /settings/providers",
        passwords:
          "Only the person changes passwords, in Settings, Providers. Give them this link: /settings/providers",
        sign_in: "Only the person changes sign_in, in Settings, Providers. Give them this link: /settings/providers",
        sharing: "Only the person shares a chat, never this tool.",
      }
      for (const [name, message] of Object.entries(answers)) {
        const result = yield* run({ action: "change", name, value: true }, config, allows())
        expect(result._tag === "Failure" && result.failure.message).toBe(message)
      }
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("names nothing it may change for a name that is not on the list", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({})], updates)
      assertions.length = 0
      for (const name of ["providers", "shell", "plugins", "mcp", "enterprise", "sandbox"]) {
        const result = yield* run({ action: "change", name, value: true }, config, allows())
        expect(result._tag === "Failure" && result.failure.message).toBe(
          "There is no setting of that name here. `list` shows them; everything else only the person changes, in Settings.",
        )
      }
      // A setting of the window is known, and answers with its page.
      const window = yield* run({ action: "change", name: "look", value: "dark" }, config, allows())
      expect(window._tag === "Failure" && window.failure.message).toBe(
        "Only the person changes look, in Settings, Look. Give them this link: /settings/appearance",
      )
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("says that this project's own value wins, and changes nothing there", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({ pick_skills: false }), project({ pick_skills: true })], updates)
      const listed = yield* run({ action: "list", about: "pick" }, config, allows())
      expect(listed._tag === "Success" && listed.success.output.settings).toMatchObject([
        { name: "pick_skills", now: "on", from: "this project's settings" },
      ])
      assertions.length = 0
      // Without an action: a name with a value is a change.
      const changed = yield* run({ name: "pick_skills", value: false }, config, allows())
      expect(changed._tag === "Failure" && changed.failure.message).toBe(
        "This project's own settings set pick_skills to on. That wins over the general settings, so change it in the project's settings file.",
      )
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("says that this project's own model wins, and changes nothing there", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const known = knownOf({ models: { "acme/big": { name: "Big Model" } } })
      const config = configOf([general({ model: "acme/big" }), project({ model: "acme/own" })], updates)
      const listed = yield* run({ action: "list", about: "main_model" }, config, allows(), known)
      expect(listed._tag === "Success" && listed.success.output.settings).toMatchObject([
        { name: "main_model", now: "acme/own", from: "this project's settings" },
      ])
      assertions.length = 0
      const changed = yield* run({ action: "change", name: "main_model", value: "acme/big" }, config, allows(), known)
      expect(changed._tag === "Failure" && changed.failure.message).toBe(
        "This project's own settings set main_model to acme/own. That wins over the general settings, so change it in the project's settings file.",
      )
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("says so when a file above the chat's folder wins, instead of a change that changes nothing", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const above = document({ pick_skills: true }, { path: "/openrho.jsonc" })
      const config = configOf([general({ pick_skills: false }), above], updates)
      const listed = yield* run({ action: "list", about: "pick" }, config, allows())
      expect(listed._tag === "Success" && listed.success.output.settings).toMatchObject([
        { name: "pick_skills", now: "on", from: "the settings file /openrho.jsonc" },
      ])
      assertions.length = 0
      const changed = yield* run({ action: "change", name: "pick_skills", value: false }, config, allows())
      expect(changed._tag === "Failure" && changed.failure.message).toBe(
        "The settings file /openrho.jsonc sets pick_skills to on. That wins over the general settings, so change it there.",
      )
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )

  it.effect("says a setting is already what was asked, without asking anyone", () =>
    Effect.gen(function* () {
      const updates: Patch[] = []
      const config = configOf([general({ pick_skills: false })], updates)
      assertions.length = 0
      const same = yield* run({ action: "change", name: "pick_skills", value: false }, config, allows())
      expect(same._tag === "Success" && same.success.content).toBe("pick_skills is already off.")
      // The file's search provider is the same value, although one is a decoded class and one is the request's JSON.
      const search = configOf([general({ websearch: { provider: "brave" } })], updates)
      const sameSearch = yield* run(
        { action: "change", name: "web_search", value: { provider: "brave" } },
        search,
        allows(),
        knownOf({ search: { brave: "Brave" } }),
      )
      expect(sameSearch._tag === "Success" && sameSearch.success.content).toBe("Web search is already Brave.")
      expect(assertions).toEqual([])
      expect(updates).toEqual([])
    }),
  )
})

describe("openrho_settings on a real settings file", () => {
  const layer = (root: string) => {
    const built = AppNodeBuilder.build(LayerNode.group([Config.node, Bus.node]), [
      Config.node.replace(Config.configured({ system: false, debounce: Duration.millis(5) })),
      Location.node.replace(
        Layer.succeed(
          Location.Service,
          Location.Service.of(
            location({ directory: AbsolutePath.make(root) }, { projectDirectory: AbsolutePath.make(root) }),
          ),
        ),
      ),
      Global.node.replace(
        Global.layerWith({ config: path.join(root, "global"), home: path.join(root, "global", "home") }),
      ),
      Credential.node.replace(emptyCredentialNode),
      WellKnown.node.replace(emptyWellknownNode),
      Watcher.node.replace(Watcher.testLayer),
    ])
    return Layer.mergeAll(built, Watcher.testLayer)
  }

  it.live("changes the value in the person's file, and their comments and order stay", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const file = path.join(tmp.path, "global", "openrho.jsonc")
        yield* Effect.promise(async () => {
          await fs.mkdir(path.dirname(file), { recursive: true })
          await fs.writeFile(file, '{\n  // my own note, keep it\n  "pick_skills": true,\n  "username": "trinity"\n}\n')
        })
        const result = yield* Effect.gen(function* () {
          const config = yield* Config.Service
          return yield* Effect.result(
            OpenRhoSettings.SettingsTool({
              config,
              permission: allows(),
              directory: tmp.path,
              known: () => Effect.succeed(knownOf()),
            }).execute({ action: "change", name: "pick_skills", value: false } as never, context),
          )
        }).pipe(Effect.provide(layer(tmp.path)))
        expect(result._tag).toBe("Success")
        const text = yield* Effect.promise(() => fs.readFile(file, "utf8"))
        expect(text).toContain("// my own note, keep it")
        expect(text).toContain('"username": "trinity"')
        expect(text).toContain('"pick_skills": false')
        expect(text.indexOf("// my own note")).toBeLessThan(text.indexOf('"pick_skills"'))
      }),
    ),
  )

  it.live(
    "sets the four main settings, reads them back, and takes them out again, keeping the comments",
    () =>
      withTempDir((tmp) =>
        Effect.gen(function* () {
          const file = path.join(tmp.path, "global", "openrho.jsonc")
          yield* Effect.promise(async () => {
            await fs.mkdir(path.dirname(file), { recursive: true })
            await fs.writeFile(file, '{\n  // my own note, keep it\n  "username": "trinity"\n}\n')
          })
          const known = knownOf({
            models: { "acme/big": { name: "Big Model" } },
            agents: { build: "primary" },
            search: { brave: "Brave" },
          })
          const result = yield* Effect.gen(function* () {
            const config = yield* Config.Service
            const tool = OpenRhoSettings.SettingsTool({
              config,
              permission: allows(),
              directory: tmp.path,
              known: () => Effect.succeed(known),
            })
            const change = (name: string, value: unknown) =>
              Effect.result(tool.execute({ action: "change", name, value } as never, context))
            const set = yield* Effect.all([
              change("main_model", "acme/big"),
              change("main_agent", "build"),
              change("web_search", { provider: "brave" }),
              change("time_zone", "Europe/Berlin"),
            ])
            const setText = yield* Effect.promise(() => fs.readFile(file, "utf8"))
            const listed = yield* Effect.result(tool.execute({ action: "list", about: "" } as never, context))
            const taken = yield* Effect.all([
              change("main_model", null),
              change("main_agent", null),
              change("web_search", null),
              change("time_zone", null),
            ])
            const backText = yield* Effect.promise(() => fs.readFile(file, "utf8"))
            const after = yield* Effect.result(tool.execute({ action: "list", about: "" } as never, context))
            return { set, setText, listed, taken, backText, after }
          }).pipe(Effect.provide(layer(tmp.path)))

          expect(result.set.map((item) => item._tag)).toEqual(["Success", "Success", "Success", "Success"])
          expect(result.setText).toContain("// my own note, keep it")
          expect(result.setText).toContain('"username": "trinity"')
          expect(result.setText).toContain('"model": "acme/big"')
          expect(result.setText).toContain('"default_agent": "build"')
          expect(result.setText).toContain('"websearch"')
          expect(result.setText).toContain('"provider": "brave"')
          expect(result.setText).toContain('"timezone": "Europe/Berlin"')
          expect(result.listed._tag === "Success" && result.listed.success.output.settings!.slice(0, 4)).toMatchObject([
            { name: "main_model", now: "Big Model", from: "the general settings" },
            { name: "main_agent", now: "build", from: "the general settings" },
            { name: "web_search", now: "Brave", from: "the general settings" },
            { name: "time_zone", now: "Europe/Berlin", from: "the general settings" },
          ])
          expect(result.taken.map((item) => item._tag)).toEqual(["Success", "Success", "Success", "Success"])
          expect(result.backText).toContain("// my own note, keep it")
          expect(result.backText).toContain('"username": "trinity"')
          expect(result.backText).not.toContain('"model"')
          expect(result.backText).not.toContain('"default_agent"')
          expect(result.backText).not.toContain('"websearch"')
          expect(result.backText).not.toContain('"timezone"')
          expect(result.after._tag === "Success" && result.after.success.output.settings!.slice(0, 4)).toMatchObject([
            { name: "main_model", now: "the default", from: "the default" },
            { name: "main_agent", now: "the default", from: "the default" },
            { name: "web_search", now: "the default", from: "the default" },
            { name: "time_zone", now: "this computer's own", from: "the default" },
          ])
        }),
      ),
    30_000,
  )
})

describe("openrho_settings in the registry", () => {
  const it = testEffect(PluginTestLayer)

  it.effect("is a tool of the openrho namespace, listed for Code Mode", () =>
    Effect.gen(function* () {
      yield* OpenRhoTools.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
      const snapshot = yield* (yield* Tool.Service).snapshot()
      const catalog = snapshot.codeModeCatalog
      expect(catalog).toBeDefined()
      const entries = catalog ? codeModeListings(catalog) : []
      expect(entries.map((entry) => entry.path)).toContain("openrho.settings")
      // Its own text says what OpenRho is, in one line, and it is offered inside the execute tool.
      const registered = (yield* (yield* Tool.Service).list()).find((item) => item.id === "openrho_settings")
      expect(registered?.description).toContain("Marketplace, Computers, Memory and Automations are parts of it")
      expect(snapshot.definitions.map((item) => item.name)).toEqual(["execute"])
    }),
  )

  it.effect("is reachable in a script as tools.openrho.settings", () =>
    Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      const sessions = yield* Session.Service
      const location = yield* Location.Service
      yield* OpenRhoTools.Plugin.effect(yield* PluginHost.make(plugins, "test"))
      const session = yield* sessions.create({ location: Location.Ref.make({ directory: location.directory }) })
      const registry = yield* Tool.Service
      const result = yield* executeTool(registry, {
        sessionID: session.id,
        ...toolIdentity,
        call: {
          type: "tool-call",
          id: "call-settings",
          name: "execute",
          input: { code: 'return await tools.openrho.settings({ action: "list", about: "look" })' },
        },
      })
      const text = result.content?.[0]?.type === "text" ? result.content[0].text : ""
      expect(JSON.parse(text)).toMatchObject({
        settings: [{ kind: "window", name: "look", link: "/settings/appearance" }],
      })
    }),
  )
})
