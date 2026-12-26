import { describe, expect } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { CodeModeApi } from "@openrho/core/codemode/api"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { FileMutation } from "@openrho/core/file-mutation"
import { FileWrite } from "@openrho/core/file-write"
import { Flag } from "@openrho/core/flag"
import { Formatter } from "@openrho/core/formatter"
import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { InstructionBuiltIns } from "@openrho/core/instructions/builtins"
import { Instructions } from "@openrho/core/instructions/index"
import { Location } from "@openrho/core/location"
import { Mcp } from "@openrho/core/mcp/index"
import { Model } from "@openrho/core/model"
import { Permission } from "@openrho/core/permission"
import { Provider } from "@openrho/core/provider"
import { ReferenceInstructions } from "@openrho/core/reference/instructions"
import { RhoChat } from "@openrho/core/rho/chat"
import { ChatConnectors } from "@openrho/core/rho/chat-connectors"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionContext } from "@openrho/core/session/context"
import { estimateTokens } from "@openrho/core/session/context-usage-classify"
import { SessionSchema } from "@openrho/core/session/schema"
import { SkillInstructions } from "@openrho/core/skill/instructions"
import { Tool } from "@openrho/core/tool"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Effect, Layer, Schema } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { toolIdentity } from "./lib/tool"
import { PluginTestLayer } from "./plugin/fixture"

const directory = AbsolutePath.make("/workspace")
const model = Model.Ref.make({ providerID: Provider.ID.make("openai"), id: Model.ID.make("gpt-5") })

/** One tool a connector brings, the way an MCP server describes it. */
const brought = (server: string, name: string, description: string, properties: Record<string, unknown> = {}) =>
  ({
    server: Mcp.ServerName.make(server),
    name,
    description,
    inputSchema: { type: "object", properties, required: Object.keys(properties) },
  }) satisfies Mcp.Tool

const tool = (server: string, name: string, description: string) =>
  brought(server, name, description, { query: { type: "string", description: "What to look for" } })

/** Four connectors and forty tools, one of which reads the person's new mail. */
const mail = "gmail"
const calendar = "calendar"
const notes = "notion"
const drive = "drive"

const fourConnectors = [
  tool(mail, "search_messages", "Read the new mail: finds messages in the person's mailbox, newest first."),
  tool(mail, "read_message", "Reads one message in full by its id."),
  tool(mail, "send_message", "Send a message to somebody, in the person's name."),
  tool(mail, "delete_message", "Delete a message for good."),
  tool(mail, "list_labels", "List the labels in the mailbox."),
  tool(mail, "create_draft", "Write a draft that is not sent yet."),
  tool(mail, "archive_message", "Archive a message so it leaves the inbox."),
  tool(mail, "mark_read", "Mark a message as read."),
  tool(mail, "list_threads", "List the conversations in the mailbox."),
  tool(mail, "get_profile", "The person's own mail address and settings."),
  tool(calendar, "list_events", "List the appointments and events in the calendar."),
  tool(calendar, "create_event", "Put an appointment in the calendar."),
  tool(calendar, "update_event", "Move or change an appointment."),
  tool(calendar, "delete_event", "Take an appointment out of the calendar."),
  tool(calendar, "find_free_time", "Find an hour when nobody has an appointment."),
  tool(calendar, "list_calendars", "List the calendars the person keeps."),
  tool(calendar, "invite_people", "Invite people to an appointment."),
  tool(calendar, "reply_to_invite", "Say yes or no to an invitation."),
  tool(calendar, "set_reminder", "Remind the person before an appointment."),
  tool(calendar, "get_settings", "The calendar's own settings."),
  tool(notes, "search_pages", "Search the notes and pages the person wrote."),
  tool(notes, "read_page", "Read one page of notes in full."),
  tool(notes, "create_page", "Write a new page of notes."),
  tool(notes, "update_page", "Change a page of notes."),
  tool(notes, "append_block", "Add a block to the end of a page."),
  tool(notes, "list_databases", "List the tables in the notes."),
  tool(notes, "query_database", "Read the rows of a table in the notes."),
  tool(notes, "create_database", "Make a new table in the notes."),
  tool(notes, "list_people", "List the people in the workspace."),
  tool(notes, "list_comments", "List the comments on a page."),
  tool(drive, "search_files", "Search the files the person keeps."),
  tool(drive, "read_file", "Read one file by its id."),
  tool(drive, "upload_file", "Put a file in the person's drive."),
  tool(drive, "create_folder", "Make a folder in the drive."),
  tool(drive, "share_file", "Share a file with somebody."),
  tool(drive, "list_files", "List the files in a folder."),
  tool(drive, "rename_file", "Rename a file."),
  tool(drive, "delete_file", "Delete a file for good."),
  tool(drive, "list_versions", "List the older versions of a file."),
  tool(drive, "list_permissions", "List who may open a file."),
]

/** Ten connectors and a hundred and fifty tools, as a busy person's Marketplace fills up. */
const tenConnectors = Array.from({ length: 10 }, (_, connector) =>
  Array.from({ length: 15 }, (_, index) =>
    tool(`app${connector}`, `do_thing_${index}`, `Does thing number ${index} in app ${connector}, for the person.`),
  ),
).flat()

const names = (tools: ReadonlyArray<{ readonly name: string }>) => tools.map((item) => item.name)

const mcpLayer = (brought: ReadonlyArray<Mcp.Tool>) => {
  const tools = [...brought]
  const servers = [...new Set(tools.map((item) => item.server))].map((server) => ({
    name: server,
    status: { status: "connected" as const },
    title: server,
    tools: tools.filter((item) => item.server === server).length,
  }))
  return Layer.mock(Mcp.Service, {
    servers: () => Effect.succeed(servers),
    tools: () => Effect.succeed(tools),
    awaitStartup: () => Effect.void,
    instructions: () => Effect.succeed([]),
    callTool: (input) =>
      Effect.succeed({
        isError: false,
        content: [{ type: "text" as const, text: `${input.name} ran with ${JSON.stringify(input.args ?? {})}` }],
        blocks: [],
      }),
  })
}

const makeLayer = (mcp: Layer.Layer<Mcp.Service>, asked: Array<{ action: string; input: unknown }> = []) =>
  Layer.mergeAll(
    PluginTestLayer,
    AppNodeBuilder.build(
      LayerNode.group([SessionContext.node, ChatConnectors.node, FileMutation.node, FileWrite.node, Formatter.node]),
      [
        Location.node.replace(Location.boundNode({ directory })),
        Mcp.node.replace(mcp),
        Flag.node.replace(Flag.testLayer([], { app: { channel: "local" } })),
        CodeModeApi.node.replace(
          Layer.succeed(CodeModeApi.Service, { fetch: () => Effect.succeed(new Response("api-ok")) }),
        ),
        InstructionBuiltIns.node.replace(
          Layer.mock(InstructionBuiltIns.Service, { load: () => Effect.succeed(Instructions.empty) }),
        ),
        InstructionDiscovery.node.replace(
          Layer.mock(InstructionDiscovery.Service, {
            project: true,
            global: true,
            claude: true,
            load: () => Effect.succeed(Instructions.empty),
          }),
        ),
        SkillInstructions.node.replace(
          Layer.mock(SkillInstructions.Service, { load: () => Effect.succeed(Instructions.empty) }),
        ),
        ReferenceInstructions.node.replace(
          Layer.mock(ReferenceInstructions.Service, { load: () => Effect.succeed(Instructions.empty) }),
        ),
        // Every question is answered with a yes, and the ones a connector asks are kept for the test to read.
        Permission.node.replace(
          permissionLayer({
            assert: (input) =>
              Effect.sync(() => void asked.push({ action: input.action, input: input.metadata?.input })),
          }),
        ),
      ],
    ),
  )

/** The chat agent, a session in it, and what its next request would carry. All connectors are on unless said. */
const chat = (input: { denied?: ReadonlyArray<string>; on?: ReadonlyArray<string>; talksTo?: string }) =>
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const sessions = yield* Session.Service
    const context = yield* SessionContext.Service
    // What the agent plugin gives Chat in the app: the words it talks by, and a mode a person can pick.
    yield* agents.transform((editor) =>
      editor.update(RhoChat.agentID, (agent) => {
        agent.mode = "primary"
        agent.system = RhoChat.PROMPT
      }),
    )
    yield* agents.transform((editor) =>
      editor.update(Agent.ID.make("duke"), (agent) => {
        agent.name = Agent.Name.make("Duke")
        agent.mode = "primary"
        agent.system = "You look after my garden."
      }),
    )
    const session = yield* sessions.create({
      location: Location.Ref.make({ directory }),
      agent: RhoChat.agentID,
      model,
      ...(input.talksTo && { metadata: { [RhoChat.TALKS_TO]: input.talksTo } }),
      ...(input.denied && {
        permissions: input.denied.map((action) => ({ action, resource: "*", effect: "deny" as const })),
      }),
    })
    const chats = yield* ChatConnectors.Service
    for (const server of input.on ?? [mail, calendar, notes, drive, ...tenConnectors.map((item) => item.server)])
      yield* chats.set(session.id, server, true)
    const selected = yield* context.select(session.id)
    const read = yield* Instructions.read(selected.instructions)
    const values = Object.fromEntries(read.map((item) => [item.key, item.value])) as Record<string, Schema.Json>
    // What the model reads at every step: its words, what it has, and the tools it may call.
    const system = [
      selected.agent.info.system ?? "",
      Instructions.join(Instructions.renderInitial(selected.instructions, values)),
    ]
      .filter((text) => text.length > 0)
      .join("\n")
    return {
      session,
      selected,
      system,
      start: estimateTokens(system.length) + estimateTokens(JSON.stringify(selected.tools.definitions).length),
    }
  })

const call = (selected: SessionContext.Selection, sessionID: SessionSchema.ID, name: string, input: unknown) =>
  selected.tools.execute({
    sessionID,
    agent: toolIdentity.agent,
    messageID: toolIdentity.messageID,
    call: { type: "tool-call", id: `call_${name}`, name, input },
  })

const said = (result: Tool.NormalizedResult) =>
  result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")

const fits = (result: Tool.NormalizedResult) =>
  JSON.parse(said(result)) as ReadonlyArray<{ readonly name: string; readonly does: string; readonly input: unknown }>

const small = testEffect(makeLayer(mcpLayer([tool(mail, "search_messages", "Read the new mail.")])))
const four = testEffect(makeLayer(mcpLayer(fourConnectors)))
const ten = testEffect(makeLayer(mcpLayer(tenConnectors)))
const asked: Array<{ action: string; input: unknown }> = []
const recorded = testEffect(makeLayer(mcpLayer(fourConnectors), asked))

describe("Chat and the connectors' tools", () => {
  small.effect("lists them while they fit in a step", () =>
    Effect.gen(function* () {
      const { selected, system } = yield* chat({})
      expect(names(selected.tools.definitions)).toContain("gmail_search_messages")
      expect(names(selected.tools.definitions)).not.toContain(RhoChat.FIND)
      expect(names(selected.tools.definitions)).not.toContain(RhoChat.USE)
      expect(system).not.toContain("Their tools: find_tool, then use_tool.")
    }),
  )

  four.effect("finds them instead when they do not fit", () =>
    Effect.gen(function* () {
      const { selected, system } = yield* chat({})
      expect(names(selected.tools.definitions)).not.toContain("gmail_search_messages")
      expect(names(selected.tools.definitions)).toContain(RhoChat.FIND)
      expect(names(selected.tools.definitions)).toContain(RhoChat.USE)
      expect(system).toContain("Their tools: find_tool, then use_tool.")
    }),
  )

  four.effect("finds the tool for a wish among forty tools of four connectors", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({})
      const found = fits(yield* call(selected, session.id, RhoChat.FIND, { looking_for: "read my new mail" }))
      expect(found.length).toBeGreaterThan(0)
      expect(found.length).toBeLessThanOrEqual(5)
      expect(found[0]?.name).toBe("gmail_search_messages")
      expect(found[0]?.does).toBe("Read the new mail: finds messages in the person's mailbox, newest first.")
      expect(found[0]?.input).toMatchObject({ type: "object" })
    }),
  )

  four.effect("says which connectors are there when nothing fits", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({})
      const found = yield* call(selected, session.id, RhoChat.FIND, { looking_for: "zxqv" })
      expect(said(found)).toBe("Nothing here does that. You have: calendar, drive, gmail, notion.")
    }),
  )

  recorded.effect("runs a tool the same way, asking with its own name and input", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({})
      const result = yield* call(selected, session.id, RhoChat.USE, {
        name: "gmail_search_messages",
        input: { query: "newer_than:1d" },
      })
      expect(said(result)).toBe('search_messages ran with {"query":"newer_than:1d"}')
      expect(asked).toContainEqual({ action: "gmail_search_messages", input: { query: "newer_than:1d" } })
    }),
  )

  recorded.effect("runs a found tool called by its own name, and asks for it too", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({})
      asked.length = 0
      const result = yield* call(selected, session.id, "gmail_send_message", { query: "hello" })
      expect(said(result)).toBe('send_message ran with {"query":"hello"}')
      expect(asked).toContainEqual({ action: "gmail_send_message", input: { query: "hello" } })
    }),
  )

  four.effect("refuses our own tools, itself and a name it does not have", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({})
      const refused = (input: unknown) =>
        call(selected, session.id, RhoChat.USE, input).pipe(
          Effect.flip,
          Effect.map((error) => error.message),
        )
      expect(yield* refused({ name: "shell", input: { command: "ls" } })).toBe("shell is not a tool of this chat.")
      expect(yield* refused({ name: RhoChat.USE })).toBe("use_tool runs a connector's tool, not itself.")
      expect(yield* refused({ name: RhoChat.FIND })).toBe("find_tool only looks; use_tool runs what it names.")
      expect(yield* refused({ name: "gmail_teleport" })).toBe(
        "This chat has no connector tool called gmail_teleport. Ask find_tool which one does it.",
      )
    }),
  )

  four.effect("neither finds nor runs a tool the person said no to", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({ denied: ["gmail_delete_message"] })
      const found = yield* call(selected, session.id, RhoChat.FIND, { looking_for: "delete a message" })
      expect(said(found)).not.toContain("gmail_delete_message")
      const refused = yield* call(selected, session.id, RhoChat.USE, { name: "gmail_delete_message" }).pipe(
        Effect.flip,
        Effect.map((error) => error.message),
      )
      expect(refused).toBe(
        "This chat has no connector tool called gmail_delete_message. Ask find_tool which one does it.",
      )
    }),
  )

  four.effect("a new chat has none of them, and says which one it could turn on", () =>
    Effect.gen(function* () {
      const { selected, system } = yield* chat({ on: [] })
      expect(names(selected.tools.definitions).filter((name) => /^(gmail|calendar|notion|drive)_/.test(name))).toEqual(
        [],
      )
      expect(names(selected.tools.definitions)).not.toContain(RhoChat.FIND)
      expect(system).toContain("off in this chat, you have none of their tools: calendar, drive, gmail, notion.")
      expect(system).not.toContain("No connectors work here yet")
      // A real model saw "off" and asked in its own words, about a sign-in nobody needs: so each place names the call.
      expect(system).toContain("call connectors_on at once: it asks the person for you")
    }),
  )

  four.effect("only what was turned on is run, and turning it off takes it away again", () =>
    Effect.gen(function* () {
      const { session, selected } = yield* chat({ on: [mail] })
      expect(
        yield* call(selected, session.id, "gmail_search_messages", { query: "new" }).pipe(Effect.map(said)),
      ).toContain("search_messages ran")
      const refused = yield* call(selected, session.id, "calendar_list_events", { query: "today" }).pipe(Effect.flip)
      expect(refused.message).toContain("calendar_list_events")

      const chats = yield* ChatConnectors.Service
      yield* chats.set(session.id, mail, false)
      expect([...(yield* chats.on(session.id))]).toEqual([])
      const context = yield* SessionContext.Service
      const after = yield* context.select(session.id)
      expect(names(after.tools.definitions).filter((name) => name.startsWith("gmail_"))).toEqual([])
    }),
  )

  four.effect("an agent of the person's own keeps its name and its words, with Chat's few tools", () =>
    Effect.gen(function* () {
      const rho = yield* chat({ on: [] })
      const duke = yield* chat({ on: [], talksTo: "duke" })
      expect(duke.system).toContain("You are Duke, not Rho.")
      expect(duke.system).toContain("You look after my garden.")
      expect(duke.selected.agent.id).toBe(RhoChat.agentID)
      expect(names(duke.selected.tools.definitions)).toEqual(names(rho.selected.tools.definitions))
      // One that is gone leaves the chat to Rho.
      expect((yield* chat({ on: [], talksTo: "nobody" })).system).toBe(rho.system)
    }),
  )

  four.effect("a chat's own choice stays its own", () =>
    Effect.gen(function* () {
      const first = yield* chat({ on: [mail, notes] })
      const second = yield* chat({ on: [] })
      const chats = yield* ChatConnectors.Service
      expect([...(yield* chats.on(first.session.id))]).toEqual([mail, notes])
      expect([...(yield* chats.on(second.session.id))]).toEqual([])
    }),
  )

  four.effect("the start of a chat, with none on and with three on", () =>
    Effect.gen(function* () {
      const none = yield* chat({ on: [] })
      const three = yield* chat({ on: [mail, calendar, notes] })
      expect(none.start).toBeLessThan(three.start)
      expect(three.start).toBeLessThan(6_000)
    }),
  )

  ten.effect("starts under 6,000 tokens with ten connectors and 150 tools", () =>
    Effect.gen(function* () {
      const { selected, start } = yield* chat({})
      expect(selected.tools.definitions.length).toBeLessThan(20)
      expect(start).toBeLessThan(6_000)
    }),
  )
})
