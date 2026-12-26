export * as RhoChat from "./chat.js"

import { ConnectorShop } from "@openrho/schema/connector-shop"
import { ToolDefinition } from "@openrho/ai/effect"
import { CodeMode, Tool, toolExpression } from "@openrho/codemode"
import type { Mcp as McpSchema } from "@openrho/schema/mcp"
import type { Model } from "@openrho/schema/model"
import type { Permission } from "@openrho/schema/permission"
import { Clock, Effect, Option, Schema } from "effect"
import { Agent } from "../agent.js"
import { Config } from "../config.js"
import { Instructions } from "../instructions/index.js"
import { Mcp } from "../mcp/index.js"
import type { SessionMessage } from "../session/message.js"
import { estimateTokens } from "../session/context-usage-classify.js"
import { ChatConnectors } from "./chat-connectors.js"
import PROMPT from "./chat.txt"

export { FOLDER, ownFolder } from "./chat-folder.js"

export { PROMPT }

export { agentID, TALKS_TO, talksTo } from "./talks-to.js"

/**
 * Chat as the person's own agent: its name and what they wrote for it, on top of how Chat works. The tools and the
 * rules stay Chat's, whatever that agent may do in Code.
 */
export const asOwn = (chat: Agent.Info, own: Agent.Info): Agent.Info => ({
  ...chat,
  system: [
    chat.system ?? PROMPT,
    `WHO YOU ARE IN THIS CHAT\nThe person made an agent of their own, called ${own.name}, and talks to it here. You are ${own.name}, not Rho. What they wrote for you decides how you talk and what you look after; what stands above about asking first and being careful stays. You remember only the chats you were in yourself: what the person told Rho or another agent, you do not know.`,
    own.system,
    typeof own.instructions === "string" ? own.instructions : own.instructions?.selected,
  ]
    .filter(Boolean)
    .join("\n\n"),
})

/** Few tools at once, each called directly: small models lose their way among many, and in a script around them. */
export const rules: Permission.Ruleset = [{ action: "execute", resource: "*", effect: "deny" }]

const HIDDEN = [
  "shell",
  "subagent",
  "glob",
  "grep",
  "patch",
  "cd",
  "todowrite",
  "request_secret",
  "cancel",
  "classify",
  "list_mcp_events",
  "list_mcp_resources",
  "read_mcp_resource",
  "vault_find_sessions",
  "vault_read_session",
  "vault_recent_handoffs",
  "automation_pause",
  "automation_resume",
]

// The desktop's browser alone is 45 tools, and they arrive as soon as a chat stands open: Chat reads the web itself.
const HIDDEN_GROUPS = ["machine_", "openrho_", "artifact_", "browser_"]

/** The tools of the coding side. What a connector brings is never among them. */
export const hides = (name: string) => HIDDEN.includes(name) || HIDDEN_GROUPS.some((group) => name.startsWith(group))

/**
 * A web page or a connector's answer is read again with every later message, so Chat shows the start of a long one
 * and keeps the whole in a file.
 */
export const RESULT_BYTES = 20 * 1024

const When = {
  anyOf: [
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["at"] },
        at: { type: "string", description: 'Once: "in 20 minutes" or "2026-10-27T09:00"' },
        tz: { type: "string" },
      },
      required: ["type", "at"],
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["every"] },
        every: { type: "string", description: '"2 hours"' },
        tz: { type: "string" },
      },
      required: ["type", "every"],
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["cron"] },
        cron: { type: "string", description: '"0 7 * * 1-5"' },
        tz: { type: "string" },
      },
      required: ["type", "cron"],
    },
  ],
}

/** What Chat says of a tool in fewer words. It is sent with every message, and a timer here only ever asks a model. */
const BRIEF: Readonly<Record<string, { description: string; inputSchema?: ToolDefinition["inputSchema"] }>> = {
  connectors_on: {
    description:
      "Turn on one of the person's connectors for this chat, by its name. It shows the person the question and waits for their yes, so call it instead of asking.",
  },
  vault_search: {
    description:
      "Search earlier chats and the folders the person added, by keywords. It does not look in their connectors, so finding nothing says nothing about their notes, mail or calendar. Say the date of what you use; a newer note may revise an older one.",
  },
  automation_create: {
    description: "Set a timer or reminder: at its time the prompt is asked in this chat, with a new answer each time.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "A short label" },
        trigger: When,
        action: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["prompt"] },
            prompt: { type: "string", description: "The whole job, for someone who knows nothing about this chat" },
          },
          required: ["type", "prompt"],
        },
      },
      required: ["name", "trigger", "action"],
    },
  },
  edit: {
    description:
      "Replace exact text in a file. oldString must stand there exactly once, without the line numbers read shows, unless replaceAll is true.",
  },
  question: {
    description:
      "Ask the person to choose, with buttons. They can always type their own answer. Put the one you recommend first.",
  },
  webfetch: {
    description: "Read a web page by its address. A long page is shown from its start; the rest is in a file.",
  },
  websearch: { description: "Search the web for anything that changes or that you are not sure of." },
}

export const brief = (tool: ToolDefinition): ToolDefinition => {
  const words = BRIEF[tool.name]

  return words
    ? ToolDefinition.make({
        ...tool,
        description: words.description,
        inputSchema: words.inputSchema ?? tool.inputSchema,
      })
    : tool
}

const MOST_WORDS = 140

/** The first sentence of what a skill does. The skill itself says the rest once it is loaded. */
export const inShort = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim()
  const first = /^.*?[.!?](?= |$)/.exec(line)?.[0] ?? line
  if (first.length <= MOST_WORDS) return first

  return `${first.slice(0, first.lastIndexOf(" ", MOST_WORDS))} ...`
}

/** Skills we ship for work on code and screens. A person's own always stand in the list. */
const SKILLS_OF_WORK = ["codemode-agents", "bottom-sheet-system", "design-study"]

const MOST_SKILLS = 10
const STEP = 5 * 60_000

/** What the list says of one that works and is off here: the call to make, since "off" alone made a model ask by itself. */
export const OFF_HERE =
  "connected, off in this chat: call connectors_on now, it asks the person for you; no sign-in needed"

/** Whether what somebody looks for is among their own connectors, so the Marketplace has nothing to add. */
export const isHere = (query: string | undefined, names: ReadonlyArray<string>) => {
  const words = (query ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

  return names.some((name) => words.some((word) => word.length > 2 && name.toLowerCase().includes(word)))
}

/** Turns a connector on for one chat. Only Chat has it, and only while one is off. */
export const TURN_ON = "connectors_on"

/** The two tools Chat offers in place of the list when the connectors bring too many to send with every step. */
export const FIND = "find_tool"
export const USE = "use_tool"

/** Above this many tokens of the connectors' own tools, Chat stops listing them and finds them instead. */
export const MANY = 1_500

const MOST_FOUND = 5

/** The connectors' tools as JSON, in tokens at the same four characters to a token the rest of the app counts with. */
// The three things a model is sent, so this and the numbers beside the connectors say the same.
const weigh = (tools: ReadonlyArray<ToolDefinition>) =>
  estimateTokens(
    JSON.stringify(
      tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })),
    ).length,
  )

/** Whether the connectors bring too many tools to name at every step. */
export const tooMany = (tools: ReadonlyArray<ToolDefinition>) => weigh(tools) > MANY

export const findTool = ToolDefinition.make({
  name: FIND,
  description:
    "Find the connector tool that does a thing: mail, calendar, files and the other apps the person added. Say what you want to do in your own words; it answers with the few best, what each does and the input each needs. Then use_tool runs one.",
  inputSchema: {
    type: "object",
    properties: {
      looking_for: {
        type: "string",
        minLength: 1,
        description: 'What you want to do, in a few words: "read my new mail".',
      },
    },
    required: ["looking_for"],
    additionalProperties: false,
  },
})

export const useTool = ToolDefinition.make({
  name: USE,
  description:
    "Run one connector tool that find_tool named, with the input it needs. It runs exactly as if you had called that tool yourself: the same question to the person, the same result.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "The tool's name, exactly as find_tool gave it." },
      input: {
        type: "object",
        additionalProperties: true,
        description: "The input that tool needs, as find_tool showed it.",
      },
    },
    required: ["name"],
    additionalProperties: false,
  },
})

const Found = Schema.Struct({ items: Schema.Array(Schema.Struct({ path: Schema.String })) })

const Asked = Schema.Struct({ looking_for: Schema.String })

/** What find_tool was asked, from the call's own input. */
export const asked = (input: unknown) =>
  Option.getOrElse(Schema.decodeUnknownOption(Asked)(input), () => ({ looking_for: "" })).looking_for

const Used = Schema.Struct({ name: Schema.String, input: Schema.optionalKey(Schema.Unknown) })

/** What use_tool was asked, from the call's own input. */
export const using = (input: unknown) => {
  const used = Option.getOrElse(Schema.decodeUnknownOption(Used)(input), () => ({ name: "", input: undefined }))
  return { name: used.name, input: used.input ?? {} }
}

/**
 * At most five connector tools for a wish, best first, as find_tool answers: each one's name, one sentence, and the
 * input it needs. The ranking is Code Mode's own search over the tools this chat may use.
 */
export const find = Effect.fn("RhoChat.find")(function* (input: {
  readonly tools: ReadonlyArray<ToolDefinition>
  readonly connectors: ReadonlyArray<string>
  readonly lookingFor: string
}) {
  if (input.lookingFor.trim() === "") return 'Say what you want to do, in a few words: "read my new mail".'
  const search = CodeMode.make({
    tools: Object.fromEntries(
      input.tools.map((tool) => [
        tool.name,
        Tool.make({
          description: tool.description,
          input: tool.inputSchema as Tool.JsonSchema,
          execute: () => Effect.void,
        }),
      ]),
    ),
  })
  const result = yield* search.execute(
    `return search(${JSON.stringify({ query: input.lookingFor, limit: MOST_FOUND })})`,
  )
  if (!result.ok) return "I could not look just now. Say it another way, or try again in a moment."
  const byExpression = new Map(input.tools.map((tool) => [toolExpression(tool.name), tool]))
  const found = Option.getOrElse(Schema.decodeUnknownOption(Found)(result.value), () => ({ items: [] }))
  const fits = found.items.flatMap((item) => byExpression.get(item.path) ?? [])
  if (fits.length === 0)
    return input.connectors.length
      ? `Nothing here does that. You have: ${input.connectors.toSorted().join(", ")}.`
      : "Nothing here does that. No connector works in this chat yet."
  return JSON.stringify(
    fits.map((tool) => ({ name: tool.name, does: inShort(tool.description), input: tool.inputSchema })),
  )
})

/** Why use_tool will not run this name, in one line, or undefined when it may. */
export const refuses = (name: string, tools: ReadonlyArray<ToolDefinition>) => {
  if (name === "") return "Say which tool to run: the name find_tool gave it."
  if (name === USE) return "use_tool runs a connector's tool, not itself."
  if (name === FIND) return "find_tool only looks; use_tool runs what it names."
  // A connector of theirs may be called like one of our groups, so theirs are looked at first.
  if (tools.some((tool) => tool.name === name)) return
  if (hides(name)) return `${name} is not a tool of this chat.`
  return `This chat has no connector tool called ${name}. Ask find_tool which one does it.`
}

const Connector = Schema.Struct({
  name: Schema.String,
  does: Schema.optionalKey(Schema.String),
  state: Schema.String,
  /** Turned on for this chat. */
  on: Schema.optionalKey(Schema.Boolean),
})

export const Facts = Schema.Struct({
  model: Schema.optionalKey(
    Schema.Struct({ name: Schema.String, pictures: Schema.Boolean, reads: Schema.optionalKey(Schema.Finite) }),
  ),
  day: Schema.String,
  clock: Schema.String,
  timezone: Schema.String,
  folder: Schema.String,
  tools: Schema.Array(Schema.String),
  connectors: Schema.Array(Connector),
  /** The connectors bring too many tools to name, so Chat finds them instead. */
  hidden: Schema.optionalKey(Schema.Boolean),
  shop: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.Struct({ id: Schema.String, does: Schema.String })),
})
export type Facts = typeof Facts.Type

const STATE: Record<string, string> = {
  pending: "is starting",
  disabled: "is switched off by the person (Marketplace, Connectors)",
  needs_auth: "waits for its sign-in: connectors_add with its name opens it",
  failed: "does not answer right now",
}

export const listed = (skills: ReadonlyArray<{ readonly id: string; readonly description?: string }>) =>
  skills
    .filter((skill) => !SKILLS_OF_WORK.includes(skill.id))
    .flatMap((skill) => (skill.description ? [{ id: skill.id, does: inShort(skill.description) }] : []))
    .toSorted((left, right) => left.id.localeCompare(right.id))
    .slice(0, MOST_SKILLS)

/** The list the model reads, from facts only. */
export function have(facts: Facts) {
  const has = (name: string) => facts.tools.includes(name)
  const sees = facts.tools.find((name) => /(^|_)sight_/.test(name))
  const ready = facts.connectors.filter((item) => item.state === "connected" && item.on)
  const off = facts.connectors.filter((item) => item.state === "connected" && !item.on)
  const waiting = facts.connectors.filter((item) => item.state !== "connected")

  return [
    "WHAT YOU HAVE RIGHT NOW",
    ...(facts.model
      ? [
          `- Model: ${facts.model.name}.${facts.model.reads ? ` It keeps up to ${facts.model.reads.toLocaleString("en-US")} tokens in mind.` : ""}`,
          facts.model.pictures
            ? "- Pictures: you see them."
            : sees
              ? `- Pictures: you cannot see pictures yourself. ${sees} describes them to you.`
              : "- Pictures: You cannot see pictures with this model. Say so, and that another model under the box can.",
        ]
      : []),
    `- Web: ${has("websearch") ? "you can search it" : "no web search"}${has("webfetch") ? "; you can read a page by its address." : "."}`,
    has("automation_create")
      ? "- Timers and reminders: automation_create sets one, automation_list shows them, automation_delete ends one."
      : "- Timers and reminders: no timers here, the person switched them off.",
    `- Files: this chat has a folder of its own, ${facts.folder}. ${has("write") ? "What you write goes there, and the person can open it." : "You can only read."}`,
    ...(ready.length
      ? [
          "- On in this chat, reading is free, sending or changing asks the person first:",
          ...ready.map((item) => `  - ${item.name}${item.does ? `: ${item.does}` : ""}`),
          ...(facts.hidden ? ["- Their tools: find_tool, then use_tool."] : []),
        ]
      : off.length
        ? []
        : ["- No connectors work here yet, so you cannot reach their mail, calendar or other apps."]),
    ...(off.length
      ? [
          `- Connected but off in this chat, you have none of their tools: ${off.map((item) => item.name).join(", ")}. When the job needs one, call connectors_on at once: it asks the person for you, so do not ask them yourself. No sign-in is needed. Until then nobody has looked in there: do not say that there is nothing.`,
        ]
      : []),
    ...waiting.map((item) => `- ${item.name} ${STATE[item.state] ?? "does not work right now"}.`),
    ...(facts.shop.length && has("connectors_add")
      ? [`- In the Marketplace, not here yet (connectors_list says what each does): ${facts.shop.join(", ")}.`]
      : []),
    ...(facts.skills.length && has("skill")
      ? [
          "- Skills, how to do a thing well. Load one with the skill tool when it fits:",
          ...facts.skills.map((item) => `  - ${item.id}: ${item.does}`),
        ]
      : []),
    `- Now: ${facts.day}, ${facts.clock}. The person's time zone is ${facts.timezone}: never ask for it.`,
    `- The next days: ${ahead(facts.day)}. Take a weekday from here, do not work it out.`,
  ].join("\n")
}

/** The week after a day, by name: a small model that reads "2026-12-29" in a calendar guesses the weekday. */
export function ahead(day: string) {
  const [, month = "", date = "", year = ""] = /^\w+, (\w+) (\d+), (\d+)$/.exec(day) ?? []
  const start = Date.parse(`${month} ${date}, ${year} 12:00 UTC`)

  return Array.from({ length: 7 }, (_, index) =>
    new Date(start + (index + 1) * 86_400_000).toLocaleDateString("en-US", {
      timeZone: "UTC",
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
  ).join("; ")
}

/** A later minute is one line. Anything else, a new day too, is the whole list again: nothing old stays beside it. */
export function changed(previous: Facts, current: Facts) {
  const same = { clock: "" }

  if (JSON.stringify({ ...previous, ...same }) !== JSON.stringify({ ...current, ...same }))
    return `Something changed. This list replaces the one before.\n${have(current)}`

  return `It is now ${current.clock}.`
}

export const instructions = Effect.fn("RhoChat.instructions")(function* (input: {
  readonly model?: Model.Info
  readonly timezone?: string
  readonly folder: string
  readonly tools: ReadonlyArray<string>
  readonly servers: ReadonlyArray<McpSchema.Server>
  /** The servers turned on for this chat. */
  readonly on: ReadonlySet<string>
  readonly rules: Permission.Ruleset
  readonly skills: ReadonlyArray<{ readonly id: string; readonly description?: string; readonly location?: string }>
  readonly hidden?: boolean
}) {
  const now = yield* Clock.currentTimeMillis
  const timeZone = input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  // In steps, so that a long job is not told the time again and again.
  const at = new Date(Math.floor(now / STEP) * STEP)
  const names = new Set<string>(input.servers.map((server) => server.name))

  const facts: Facts = {
    ...(input.model && {
      model: {
        name: input.model.name,
        pictures: input.model.capabilities.input.includes("image"),
        ...(input.model.limit.context > 0 && { reads: input.model.limit.context }),
      },
    }),
    day: at.toLocaleDateString("en-US", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
    clock: at.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }),
    timezone: timeZone,
    folder: input.folder,
    tools: input.tools.toSorted(),
    connectors: connectors(input)
      .map(({ server, ...item }) => ({ ...item, ...(input.on.has(server) && { on: true }) }))
      .toSorted((left, right) => left.name.localeCompare(right.name)),
    ...(input.hidden && { hidden: true }),
    shop: ConnectorShop.offers.filter((item) => !ConnectorShop.has(item, names, input.rules)).map((item) => item.name),
    skills: listed(input.skills),
  }

  return Instructions.make<Facts>({
    key: Instructions.Key.make("rho/chat-have"),
    codec: Schema.toCodecJson(Facts),
    read: Effect.succeed(facts),
    render: { initial: have, changed, removed: () => "The list of what you have in Chat no longer applies." },
  })
})

/** The connectors as the person sees them: the parts they added, or the shop's own name for the rest. */
export const connectors = (input: {
  readonly servers: ReadonlyArray<McpSchema.Server>
  readonly rules: Permission.Ruleset
}) => {
  const names = new Set<string>(input.servers.map((server) => server.name))
  const offer = (name: string) => ConnectorShop.offers.find((item) => item.server === name)
  // RHOBEAR's connector is several things: only those the person added are there.
  const added = ConnectorShop.offers.filter((item) => item.tools && ConnectorShop.has(item, names, input.rules))

  return input.servers.flatMap((server) => {
    const state = server.status.status
    const parts = added.filter((item) => item.server === server.name)
    if (parts.length) return parts.map((item) => ({ server: server.name, name: item.name, does: item.line, state }))
    const known = offer(server.name)
    const does = known?.tools ? undefined : known?.line

    return [
      {
        server: server.name,
        name: (known && !known.tools && known.name) || server.title || server.name,
        ...(does && { does }),
        state,
      },
    ]
  })
}

/** What the person chooses from for one chat: each connector, whether it is on, and what it adds to every step. */
export const choices = Effect.fn("RhoChat.choices")(function* (on: ReadonlySet<string>) {
  const mcp = yield* Mcp.Service
  const config = yield* Config.Service
  const [servers, tools, documents] = yield* Effect.all([mcp.servers(), mcp.tools(), config.entries()])
  const rules = documents.flatMap((entry) => (entry.type === "document" ? (entry.info.permissions ?? []) : []))
  const parts = Map.groupBy(connectors({ servers, rules }), (item) => item.server)

  return {
    // What RHOBEAR's own connector brings is turned on as one, for it is one server.
    connectors: [...parts].map(([server, items]) => ({
      server,
      name: items.map((item) => item.name).join(", "),
      ...(items.length === 1 && items[0].does && { does: items[0].does }),
      connected: items[0].state === "connected",
      on: on.has(server),
      tokens: ChatConnectors.weigh(server, tools),
    })),
    most: MANY,
    finding: weigh([findTool, useTool]),
  }
})

const THING =
  "(?:e-?mails?|mails?|inbox|messages?|calendar|appointments?|events?|files?|timer|reminder|alarm|notion|drive|slack)"

const CLAIM = new RegExp(
  String.raw`(?:^|[.!:,;\n]\s*|\band\s+)(?:done[,.!]?\s*)?I(?:'ve|’ve| have)?\s+(?:just\s+|already\s+|now\s+)*` +
    // The message it answers is no connector: having read that one is true without a tool.
    String.raw`(?!read\s+(?:your|the|this)\s+message\b)` +
    String.raw`(?:read|checked|looked (?:at|through|in|into)|went through|searched|sent|posted|replied to|answered|deleted|archived|added|booked|scheduled|set(?: up)?|created)\s+` +
    String.raw`(?:(?:the|your|a|an|all|you|new|latest|unread|\w+'s)\s+){0,4}${THING}\b`,
  "i",
)

/** "I read your mail" and the like. Said in a turn without one working tool call, it is made up. */
export function claims(text: string) {
  return CLAIM.test(
    text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]+`|"[^"\n]*"|“[^”\n]*”/g, "").replace(/\bif I [^.!?\n]*/gi, ""),
  )
}

export const NOTICE = "rho/chat-made-up"

export const CORRECT =
  "You just said that you did something, but no tool did it in this turn, so it did not happen. Take it back in one plain sentence. Then really do it with a tool, or say in one line what is missing."

/** The turn ended on such a claim, no tool answered in it, and the model was not told so yet. */
export function madeUp(messages: ReadonlyArray<SessionMessage.Info>) {
  const turn = messages.slice(messages.findLastIndex((message) => message.type === "user") + 1)
  if (turn.some((message) => message.type === "synthetic" && message.metadata?.notice === NOTICE)) return false
  const said = turn.flatMap((message) => (message.type === "assistant" ? message.content : []))
  if (said.some((part) => part.type === "tool" && part.state.status === "completed")) return false
  const last = turn.findLast((message) => message.type === "assistant")

  return (
    last?.type === "assistant" &&
    claims(last.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"))
  )
}
