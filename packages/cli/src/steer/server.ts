import { realpath } from "node:fs/promises"
import path from "node:path"
import { Server, type CallToolResult, type Tool } from "@modelcontextprotocol/server"
import type { ModelInfo, OpenRhoClient, SessionInfo, SessionMessageInfo } from "@openrho/client"
import { directoryAllowed } from "@openrho/server/known-folders"
import { Schema } from "effect"
import { OPENRHO_VERSION } from "../version"
import { errorMessage } from "../util/error"
import { askingRules } from "./rules"

/**
 * OpenRho as an MCP server: another agent on this computer lists and reads chats, starts one, and steers the ones it
 * started. It speaks over stdin and stdout only, so nothing listens on a port, and answers nothing until the person
 * turned sharing on.
 *
 * What a chat does beyond reading its own folder is asked in OpenRho (rules.ts). The other agent sees that a question
 * waits; no tool here answers one. The person's own chats run under rules made for the person, so they can be read but
 * not written to.
 */

const OFF =
  "OpenRho is not shared with other agents. The person can turn it on with: mcp sharing on. Do not turn it on for them."

/** On a chat another agent started. */
const STARTED = "startedByAgent"

const Chat = Schema.String.annotate({ description: "The chat's id, from start_chat or list_chats" })
const Seconds = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 50 }))

const inputs = {
  list_folders: Schema.Struct({}),
  list_models: Schema.Struct({
    folder: Schema.optionalKey(
      Schema.String.annotate({ description: "A folder from list_folders, for models only its settings add" }),
    ),
  }),
  list_chats: Schema.Struct({
    search: Schema.optionalKey(Schema.String.annotate({ description: "Words in the chat's title" })),
    folder: Schema.optionalKey(Schema.String.annotate({ description: "Only chats in this folder" })),
  }),
  read_chat: Schema.Struct({
    chat: Chat,
    before: Schema.optionalKey(
      Schema.String.annotate({ description: "`older` from the last answer, for older messages" }),
    ),
  }),
  start_chat: Schema.Struct({
    folder: Schema.String.annotate({ description: "A folder from list_folders, or one inside it" }),
    message: Schema.String.annotate({ description: "What to do, with everything OpenRho needs to know" }),
    model: Schema.optionalKey(
      Schema.String.annotate({ description: "An id from list_models. Leave it out for the person's own choice" }),
    ),
  }),
  send_message: Schema.Struct({ chat: Chat, message: Schema.String }),
  wait_for_chat: Schema.Struct({
    chat: Chat,
    seconds: Schema.optionalKey(
      Seconds.annotate({ description: "How long to wait before answering that it still works. 25 when left out" }),
    ),
  }),
  stop_chat: Schema.Struct({ chat: Chat }),
}

type Name = keyof typeof inputs
type Input<N extends Name> = (typeof inputs)[N]["Type"]

const look = { readOnlyHint: true, openWorldHint: false }
const act = { readOnlyHint: false, destructiveHint: true, openWorldHint: true }

const about: Record<
  Name,
  { readonly title: string; readonly description: string; readonly annotations: Tool["annotations"] }
> = {
  list_folders: {
    title: "List folders",
    description: "The project folders the person opened in OpenRho. A chat can only be started in one of these.",
    annotations: look,
  },
  list_models: {
    title: "List models",
    description: "The models the person can use in OpenRho.",
    annotations: look,
  },
  list_chats: {
    title: "List chats",
    description:
      "The newest chats in OpenRho. `yours` marks the ones started by another agent; only those can be written to.",
    annotations: look,
  },
  read_chat: {
    title: "Read a chat",
    description: "What was said in a chat, oldest first. Tool output and thinking are left out.",
    annotations: look,
  },
  start_chat: {
    title: "Start a chat",
    description:
      "Starts work in OpenRho on this computer and returns the chat's id at once. OpenRho asks the person before it changes a file, runs a command or goes online. Follow it with wait_for_chat.",
    annotations: act,
  },
  send_message: {
    title: "Send a message",
    description: "Says more in a chat that was started with start_chat. The person's own chats cannot be written to.",
    annotations: act,
  },
  wait_for_chat: {
    title: "Wait for a chat",
    description:
      "Waits until a chat is done or needs the person, and gives its last answer. `asks` means the person has to answer in OpenRho first: tell them, you cannot answer it.",
    annotations: look,
  },
  stop_chat: {
    title: "Stop a chat",
    description: "Stops the work in a chat that was started with start_chat.",
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
}

const names = Object.keys(inputs) as Name[]
const isName = (name: string): name is Name => (names as string[]).includes(name)

const definitions = names.map(
  (name): Tool => ({
    name,
    ...about[name],
    inputSchema: Schema.toJsonSchemaDocument(inputs[name]).schema as Tool["inputSchema"],
  }),
)

export type Options = {
  readonly connect: () => Promise<OpenRhoClient>
  readonly home: string
  /** OpenRho's own settings folder. It is listed like a project, but nobody opened it. */
  readonly settings: string
  /** Resolves once the providers of a folder are loaded; before that its lists are empty. */
  readonly ready: (client: OpenRhoClient, directory: string) => Promise<void>
  /** Between two looks at a chat that works. */
  readonly pollMs?: number
}

/** A refusal the other agent reads. Everything else that fails is reported the same way. */
class Refused extends Error {}

export function makeServer(options: Options) {
  const server = new Server(
    { name: "openrho", title: "OpenRho", version: OPENRHO_VERSION },
    { capabilities: { tools: {} } },
  )
  const tools = makeTools(options)

  server.setRequestHandler("tools/list", () => ({ tools: definitions }))
  server.setRequestHandler("tools/call", async (request, context): Promise<CallToolResult> => {
    const { name } = request.params
    if (!isName(name)) return failed(`There is no tool ${name}`)
    try {
      const client = await options.connect()
      if (!(await client.experimental.sharing.get()).enabled) return failed(OFF)
      const input = Schema.decodeUnknownSync(inputs[name])(request.params.arguments ?? {})
      const run = tools[name] as (client: OpenRhoClient, input: unknown, signal: AbortSignal) => Promise<unknown>
      return {
        content: [{ type: "text", text: JSON.stringify(await run(client, input, context.mcpReq.signal), null, 2) }],
      }
    } catch (error) {
      return failed(errorMessage(error))
    }
  })
  return server
}

const failed = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] })

function makeTools(options: Options): {
  [N in Name]: (client: OpenRhoClient, input: Input<N>, signal: AbortSignal) => Promise<unknown>
} {
  const folders = async (client: OpenRhoClient) =>
    (await client.project.list())
      .flatMap((project) => [project.canonical, ...project.sandboxes])
      .filter((dir) => dir !== options.settings)

  const models = async (client: OpenRhoClient, directory: string) => {
    await options.ready(client, directory)
    return (await client.model.list({ location: { directory } })).data.filter((model) => model.enabled)
  }

  const folder = async (client: OpenRhoClient, dir: string) => {
    if (!path.isAbsolute(dir)) throw new Refused("Give the folder's full path")
    // Links are followed first, so that one inside a project does not lead out of it.
    const real = await realpath(dir).catch(() => undefined)
    if (!real) throw new Refused(`There is no folder ${dir}`)
    const known = await Promise.all((await folders(client)).map((root) => realpath(root).catch(() => root)))
    if (!directoryAllowed(real, known, { home: options.home }))
      throw new Refused("The person has not opened this folder in OpenRho. list_folders has the ones they did")
    return real
  }

  const own = async (client: OpenRhoClient, chat: string) => {
    const session = await client.session.get({ sessionID: chat })
    if (!isOwn(session)) throw new Refused("This is the person's own chat: it can be read, not written to")
    return session
  }

  const say = (client: OpenRhoClient, chat: string, text: string) => client.session.prompt({ sessionID: chat, text })

  return {
    list_folders: async (client) => ({ folders: await folders(client) }),

    list_models: async (client, input) => {
      const directory = input.folder ? await folder(client, input.folder) : options.settings
      return { models: (await models(client, directory)).map(shownModel) }
    },

    list_chats: async (client, input) => {
      const page = await client.session.list({
        parentID: null,
        limit: 30,
        ...(input.search ? { search: input.search } : {}),
        ...(input.folder ? { directory: input.folder } : {}),
      })
      return { chats: page.data.map(shownChat) }
    },

    read_chat: async (client, input) => {
      const page = await client.message.list({
        sessionID: input.chat,
        limit: 40,
        ...(input.before ? { cursor: input.before } : { order: "desc" as const }),
      })
      return {
        messages: page.data.flatMap(shownMessage).reverse(),
        ...(page.cursor.next ? { older: page.cursor.next } : {}),
      }
    },

    start_chat: async (client, input) => {
      const directory = await folder(client, input.folder)
      const location = { directory }
      const available = await models(client, directory)
      const chosen = available.find((model) => modelName(model) === input.model)
      if (input.model && !chosen) throw new Refused("The person has no such model. list_models has the ones they have")
      const agents = (await client.agent.list({ location })).data
      const agent = agents.find((item) => item.id === "build") ?? agents.find((item) => item.mode !== "subagent")
      const session = await client.session.create({
        location,
        permissions: askingRules(agent),
        metadata: { [STARTED]: true },
        // Named, so that the rules above are the ones of the agent that runs.
        ...(agent ? { agent: agent.id } : {}),
        ...(chosen ? { model: { id: chosen.id, providerID: chosen.providerID } } : {}),
      })
      await say(client, session.id, input.message)
      return { chat: session.id, folder: directory }
    },

    send_message: async (client, input) => {
      await own(client, input.chat)
      await say(client, input.chat, input.message)
      return { chat: input.chat, sent: true }
    },

    wait_for_chat: async (client, input, signal) => {
      const until = Date.now() + (input.seconds ?? 25) * 1000
      while (true) {
        const state = await stateOf(client, input.chat)
        if (state.state !== "working" || Date.now() >= until || signal.aborted) return state
        await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 700))
      }
    },

    stop_chat: async (client, input) => {
      await own(client, input.chat)
      await client.session.interrupt({ sessionID: input.chat })
      return { chat: input.chat, stopped: true }
    },
  }
}

async function stateOf(client: OpenRhoClient, chat: string) {
  const session = await client.session.get({ sessionID: chat })
  const [requests, forms] = await Promise.all([
    client.permission.request.list({ location: { directory: session.location.directory } }),
    client.session.form.list({ sessionID: chat }),
  ])
  // A subagent's question holds up the chat it works for.
  const asks = (
    await Promise.all(
      requests.data.map(async (item) => ((await belongs(client, item.sessionID, chat)) ? item : undefined)),
    )
  ).filter((item) => item !== undefined)
  if (asks.length > 0 || forms.length > 0)
    return {
      state: "asks" as const,
      asks: [...asks.map((item) => `${item.action}: ${item.resources.join(", ")}`), ...forms.map((form) => form.title)],
    }

  // Work moves from the inbox to the running chat, so reading in that order cannot miss it.
  if ((await client.session.inbox.list({ sessionID: chat })).length > 0) return { state: "working" as const }
  if (chat in (await client.session.active())) return { state: "working" as const }

  const { data } = await client.message.list({ sessionID: chat, limit: 20, order: "desc" })
  const answer = data.find((message) => message.type === "assistant")
  const text = answer ? shownMessage(answer)[0]?.text : undefined
  const outcome = (await client.session.get({ sessionID: chat })).outcome
  return {
    state:
      outcome === "failed" ? ("failed" as const) : outcome === "interrupted" ? ("stopped" as const) : ("done" as const),
    ...(text ? { answer: text } : {}),
    ...(outcome === "failed" && answer?.error ? { error: answer.error.message } : {}),
  }
}

async function belongs(client: OpenRhoClient, sessionID: string, chat: string): Promise<boolean> {
  if (sessionID === chat) return true
  const parent = await client.session.get({ sessionID }).then(
    (session) => session.parentID,
    () => undefined,
  )
  return parent ? belongs(client, parent, chat) : false
}

const isOwn = (session: SessionInfo) => session.metadata?.[STARTED] === true

const modelName = (model: ModelInfo) => `${model.providerID}/${model.id}`

const shownModel = (model: ModelInfo) => ({
  id: modelName(model),
  name: model.name,
  // Zero is unknown, and unknown is left out.
  ...(model.limit.context > 0 ? { context: model.limit.context } : {}),
})

const shownChat = (session: SessionInfo) => ({
  chat: session.id,
  title: session.title ?? "New chat",
  folder: session.location.directory,
  updated: new Date(session.time.updated).toISOString(),
  yours: isOwn(session),
})

function shownMessage(message: SessionMessageInfo) {
  if (message.type === "user") return [{ from: "person", text: message.text }]
  if (message.type !== "assistant") return []
  const text = message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim()
  return text ? [{ from: "openrho", text }] : []
}
