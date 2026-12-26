export * as McpTool from "./mcp.js"

import { GuardJudge } from "../guard/judge.js"
import { ToolFailure } from "@openrho/ai/effect"
import { McpEvent } from "@openrho/schema/mcp-event"
import { Context, Effect, Fiber, type JsonSchema, Layer, Option, PubSub, Schema, Semaphore, Stream } from "effect"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { isRecord } from "@openrho/util/record"
import type { Session } from "@openrho/schema/session"
import { extension } from "mime-types"
import { Bus } from "../bus.js"
import { CodeModeExecution } from "../codemode/execution.js"
import { Flag } from "../flag.js"
import type { Guard } from "../guard.js"
import { GuardBig } from "../guard/big.js"

import { AppConnections } from "../mcp/app-connections.js"
import { Mcp } from "../mcp/index.js"
import { Mime } from "../mime.js"
import { Permission } from "../permission.js"
import { askedAtTheComputer } from "../rho/asked.js"
import { SessionErrors } from "../session/error.js"
import { SessionStore } from "../session/store.js"
import { Tool } from "../tool.js"
import { ToolOutput } from "../tool-output.js"
import { ReadToolFileSystem } from "./read-filesystem.js"
import { effectiveName, normalizedName } from "./runtime.js"

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const decodeAppResult = Schema.decodeUnknownEffect(Mcp.AppCallResult)

/**
 * Registry namespace and permission action names for MCP tools.
 */
export const namespace = (server: string) => normalizedName({ name: server })
export const name = (server: string, tool: string) =>
  effectiveName({ name: tool, options: { namespace: namespace(server) } })

/** Why an MCP App's view could not read a resource or call a tool, which goes back to the view. */
export class AppRefusedError extends Schema.TaggedError<AppRefusedError>()("McpTool.AppRefusedError", {
  message: Schema.String,
}) {}

export interface Interface {
  /**
   * Wait for the initial MCP tool registration, give servers still connecting a bounded chance to
   * finish, then bring the registry up to date without waiting for the debounced reload.
   */
  readonly flush: Effect.Effect<void>
  /** What the guard reads about the connector tool behind a permission action, before it is called. */
  readonly facts: (action: string) => Effect.Effect<Guard.Facts | undefined>
  /** Why this tool asks every time, so that a script using it is asked about before anybody has left. */
  readonly asks: (action: string) => Effect.Effect<string | undefined>
  /**
   * Experimental: reads a resource for an MCP App's view in a Session. A view reads its server's `ui://` resources
   * freely; any other resource asks as `openrho_read_mcp_resource` does.
   */
  readonly appResource: (input: {
    readonly sessionID: Session.ID
    readonly server: string
    readonly uri: string
  }) => Effect.Effect<Mcp.ResourceContent, AppRefusedError | SessionErrors.NotFoundError | Mcp.NotFoundError>
  /**
   * Experimental: calls a tool for an MCP App's view in a Session, asking as the model's call of it would. Only tools
   * the server lets its app call run; a failed call is a result with `isError`, as the view expects.
   */
  readonly appCall: (input: {
    readonly sessionID: Session.ID
    readonly server: string
    readonly name: string
    readonly args: Record<string, unknown>
  }) => Effect.Effect<Mcp.AppCallResult, AppRefusedError | SessionErrors.NotFoundError>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/McpTool") {}

/** One tool for many things says in its input which one: `stripe_api_operation_id: "PostRefunds"`. */
const OPERATION = /(?:^|_)(?:operation|operation_id|method|path|endpoint|url|uri|action|tool_slug)$/

/** Words that only say on what: they count beside an operation, or in a tool made for many. */
const ABOUT = /(?:^|_)(?:service|resource)$/

const fieldsOf = (input: unknown): [string, unknown][] =>
  typeof input === "object" && input !== null ? Object.entries(input) : []

/** What the input says it does, one item an operation; nothing when it names none, "" when in no words to be used. */
function operationOf(tool: string, input: unknown) {
  const made = GuardJudge.general(tool)
  // Composio's one tool for everything lists what it runs: `tools: [{ tool_slug }]`.
  const listed = fieldsOf(input).flatMap(([key, value]) =>
    key === "tools" && Array.isArray(value) ? value.map(fieldsOf) : [],
  )
  const said = [fieldsOf(input), ...listed].flatMap((fields) => {
    const named = fields.flatMap(([key, value]) => {
      const name = key.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase()
      const operation = OPERATION.test(name)
      if (!operation && !ABOUT.test(name)) return []
      const address = /(?:^|_)(?:path|endpoint|url|uri)$/.test(name)
      // A web address says something only in a tool made for calling one.
      if (/(?:^|_)(?:url|uri)$/.test(name) && !made) return []
      // A path counts as an API's, or in such a tool: a file's name says nothing about money.
      if (name.endsWith("path") && !made && !/^\/?v\d+\//.test(String(value))) return []
      const whole = typeof value === "string" ? value : ""
      // The site and what stands behind "?" do not say what is done; both go before the length is measured.
      const cut = address ? (whole.replace(/^[a-z][\w+.-]*:\/\/[^/?#]*/i, "").split(/[?#]/)[0] ?? "") : whole
      if (cut.length > 120) return [{ operation, text: "http:unread" }]
      const text = cut.replace(/[,;:~]/g, " ")
      if (/^(?:(?:http|request)_)?method$/.test(name) && /^(?:get|head)$/i.test(text))
        return [{ operation, text: "http:read" }]

      // Where the call goes or on what, not what it is told to do: only this much a GET calms.
      return [{ operation, text: address || ABOUT.test(name) ? `~${text}` : text }]
    })
    if (!made && !named.some((item) => item.operation)) return []

    return named.length === 0 ? [] : [named.map((item) => item.text).join(";")]
  })

  return said.length === 0 ? undefined : said.join(",")
}

/** What the connector itself says about a tool. */
export const connectorFacts = (tool: Mcp.Tool, input?: unknown, call?: string, run?: string) => {
  const price = GuardBig.listed(tool._meta)
  const operation = operationOf(tool.name, input)
  return {
    server: tool.server,
    tool: tool.name,
    ...(call === undefined ? {} : { call }),
    ...(run === undefined ? {} : { run }),
    ...(typeof tool.annotations?.readOnlyHint === "boolean" ? { readOnly: tool.annotations.readOnlyHint } : {}),
    ...(typeof tool.annotations?.destructiveHint === "boolean"
      ? { destructive: tool.annotations.destructiveHint }
      : {}),
    ...(operation === undefined ? {} : { operation }),
    ...(price === undefined ? {} : { price }),
  }
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const mcp = yield* Mcp.Service
    const tools = yield* Tool.Service
    const bus = yield* Bus.Service
    const permission = yield* Permission.Service
    const toolOutput = yield* ToolOutput.Service
    const sessions = yield* SessionStore.Service
    const apps = yield* Flag.enabled("mcp_apps")
    const lock = Semaphore.makeUnsafe(1)
    let discovered: Mcp.Tool[] = []

    // Register once after initial discovery; only subsequent updates need a debounced reload.
    const initial = yield* lock
      .withPermit(
        Effect.gen(function* () {
          discovered = yield* mcp.tools()
          yield* tools.transform((editor) => {
            for (const tool of discovered) {
              const price = GuardBig.listed(tool._meta)
              // MCP Apps: a tool the server shows only to its app is never offered to the model.
              if (apps && !appView(tool).visibility.includes("model")) continue
              const view = apps ? appView(tool).resourceUri : undefined
              editor.add({
                name: tool.name,
                options: {
                  namespace: namespace(tool.server),
                  ...(price === undefined ? {} : { price }),
                  // MCP only defines idempotentHint for tools that write; a read-only tool is safe to repeat too.
                  codemode:
                    tool.codemode === false
                      ? false
                      : tool.annotations?.readOnlyHint === true || tool.annotations?.idempotentHint === true
                        ? { idempotent: true }
                        : true,
                },
                description: tool.description ?? "",
                input: tool.inputSchema as JsonSchema.JsonSchema,
                output: (tool.outputSchema ?? {}) as JsonSchema.JsonSchema,
                execute: (input, context) =>
                  Effect.gen(function* () {
                    // A helper the script started calls in a turn of its own: only the script's own calls name its run.
                    const execution = context.codemode
                      ? Option.getOrUndefined(yield* Effect.serviceOption(CodeModeExecution.Service))
                      : undefined
                    yield* permission.assert({
                      action: name(tool.server, tool.name),
                      resources: ["*"],
                      save: ["*"],
                      required: AppConnections.asksEveryTime(tool),
                      metadata: { input: input ?? {}, connector: { server: tool.server, tool: tool.name } },
                      facts: { connector: connectorFacts(tool, input, context.id, execution?.runID) },
                      ...Permission.invocation(context),
                    })
                    // Read after the permission: a call approved on the phone was not asked at the computer alone.
                    // A chat that cannot be read is no reason to stop the tool: then the call says nothing.
                    const last = yield* sessions
                      .lastInput(context.sessionID)
                      .pipe(Effect.catchDefect(() => Effect.succeed(undefined)))
                    const result = yield* mcp
                      .callTool({
                        server: tool.server,
                        name: tool.name,
                        args: (input ?? {}) as Record<string, unknown>,
                        sessionID: context.sessionID,
                        atTheComputer: askedAtTheComputer(context.sessionID, last),
                      })
                      .pipe(
                        Effect.catchTags({
                          "MCP.NotFoundError": (error) =>
                            new ToolFailure({ message: `MCP server "${error.server}" is not available` }),
                          "MCP.ToolCallError": (error) => new ToolFailure({ message: error.message }),
                        }),
                      )
                    if (result.isError)
                      return yield* new ToolFailure({
                        message:
                          result.content
                            .flatMap((part) => (part.type === "text" ? [part.text] : []))
                            .join("\n")
                            .trim() || "MCP tool returned an error",
                      })
                    const content = yield* Effect.forEach(result.content, (part) => toContent(part, toolOutput))
                    const text = content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
                    const output = () => {
                      if (result.structured !== undefined) return result.structured
                      if (text === "") return null
                      // Agents assume JSON returned as text is already an object, so parse it when the server declares no schema.
                      if (tool.outputSchema === undefined && (text.startsWith("{") || text.startsWith("[")))
                        return Option.getOrElse(decodeJson(text), () => text)
                      return text
                    }
                    return {
                      output: output(),
                      ...(content.length === 0 ? {} : { content }),
                      // The app reads its view and calls the server back by these; the model never sees metadata.
                      ...(view
                        ? {
                            metadata: {
                              mcpApp: {
                                server: tool.server,
                                resourceUri: view,
                                // Text, links and text resources only: binary data is already kept once for the model, and the
                                // view can fetch it through the server.
                                content: result.blocks.filter(
                                  (block) =>
                                    block.type === "text" ||
                                    block.type === "resource_link" ||
                                    (block.type === "resource" && isRecord(block.resource) && "text" in block.resource),
                                ),
                                ...(result.structured === undefined ? {} : { structuredContent: result.structured }),
                                ...(result.meta ? { meta: result.meta } : {}),
                              },
                            },
                          }
                        : {}),
                    }
                  }).pipe(
                    Effect.mapError((error) => {
                      if (error instanceof ToolFailure) return error
                      if (error instanceof Permission.BlockedError)
                        return new ToolFailure({ message: error.message, error })
                      if (error instanceof Permission.CorrectedError)
                        return new ToolFailure({ message: error.feedback, error })
                      return new ToolFailure({ message: `Unable to execute ${name(tool.server, tool.name)}`, error })
                    }),
                  ),
              })
            }
          })
        }),
      )
      .pipe(Effect.forkScoped)
    const reconcile = lock.withPermit(
      Effect.gen(function* () {
        discovered = yield* mcp.tools()
        yield* tools.reload()
      }),
    )

    // Servers announce tools in bursts and each read loads the whole catalog, so settle and refresh
    // once. The bus subscription stays eager; only the already-open sliding subscription is debounced.
    const changes = yield* PubSub.sliding<void>(1)
    yield* bus.subscribe(McpEvent.ToolsChanged).pipe(
      Stream.runForEach(() => PubSub.publish(changes, undefined)),
      Effect.forkScoped({ startImmediately: true }),
    )
    const updates = yield* PubSub.subscribe(changes)
    yield* Stream.fromSubscription(updates).pipe(
      Stream.debounce("100 millis"),
      Stream.runForEach(() => reconcile),
      Effect.forkScoped({ startImmediately: true }),
    )
    const refuse = (message: string) => new AppRefusedError({ message })
    // A view acts for the user, so a denial or decline goes back to it rather than ending a step as a tool call's does.
    const ask = (input: Permission.AssertInput) =>
      permission.assert(input).pipe(
        Effect.catchDefect((defect) =>
          defect instanceof Permission.DeclinedError
            ? Effect.fail(refuse("The user declined the request"))
            : Effect.die(defect),
        ),
        Effect.catchTags({
          "Permission.BlockedError": (error) => Effect.fail(refuse(error.message)),
          "Permission.CorrectedError": (error) => Effect.fail(refuse(error.feedback)),
        }),
      )
    const enabled = apps ? Effect.void : Effect.fail(refuse("MCP Apps are not enabled"))

    return Service.of({
      facts: (action) =>
        Effect.sync(() => {
          const tool = discovered.find((tool) => name(tool.server, tool.name) === action)
          return tool && { connector: connectorFacts(tool) }
        }),
      asks: (action) =>
        Effect.sync(() => {
          const tool = discovered.find((tool) => name(tool.server, tool.name) === action)
          return tool && AppConnections.asksEveryTime(tool)
        }),
      appResource: Effect.fn("McpTool.appResource")(function* (input) {
        yield* enabled
        if (!input.uri.startsWith("ui://"))
          yield* ask({
            action: "openrho_read_mcp_resource",
            resources: [`${input.server}:${input.uri}`],
            save: [`${input.server}:*`],
            metadata: {
              server: input.server,
              uri: input.uri,
              connector: { server: input.server, tool: "read resource" },
              app: true,
            },
            later: true,
            sessionID: input.sessionID,
          })
        const content = yield* mcp
          .readResource({ server: input.server, uri: input.uri })
          .pipe(Effect.mapError((error) => (error instanceof Mcp.NotFoundError ? error : refuse(error.message))))
        if (!content) return yield* refuse(`MCP server "${input.server}" offers no resources`)
        return content
      }),
      appCall: Effect.fn("McpTool.appCall")(function* (input) {
        yield* enabled
        const tool = (yield* mcp.tools()).find((tool) => tool.server === input.server && tool.name === input.name)
        // An app reaches only its own server's tools that the server lets it call; the route takes the server the view came from.
        if (!tool || !appView(tool).visibility.includes("app"))
          return yield* refuse(`MCP server "${input.server}" has no tool "${input.name}" its app can call`)
        yield* ask({
          action: name(tool.server, tool.name),
          resources: ["*"],
          save: ["*"],
          required: AppConnections.asksEveryTime(tool),
          // A panel of an old chat acts when it is opened again, long after the person said "Just go" to an agent.
          metadata: { input: input.args, app: true, connector: { server: tool.server, tool: tool.name } },
          later: true,
          facts: { connector: connectorFacts(tool, input.args) },
          sessionID: input.sessionID,
        })
        return yield* mcp
          .callTool({ server: tool.server, name: tool.name, args: input.args, sessionID: input.sessionID })
          .pipe(
            Effect.flatMap((result) =>
              // Absent fields stay absent: the schema's optional keys refuse an explicit undefined.
              decodeAppResult({
                isError: result.isError,
                content: result.blocks,
                ...(result.structured === undefined ? {} : { structuredContent: result.structured }),
                ...(result.meta === undefined ? {} : { _meta: result.meta }),
              }),
            ),
            Effect.catch((error) =>
              Effect.succeed({ isError: true, content: [{ type: "text", text: error.message }] }),
            ),
          )
      }),
      flush: Effect.gen(function* () {
        yield* Fiber.await(initial)
        yield* mcp.awaitStartup()
        // Each catalog refresh creates new tool objects, so identity shows whether the registry is behind.
        const current = yield* mcp.tools()
        if (current.length !== discovered.length || current.some((tool, index) => tool !== discovered[index]))
          yield* reconcile
      }),
    })
  }),
)

/** The view an MCP Apps tool names in `_meta.ui` and who may call it, which is everyone for other tools. */
const appView = (tool: Mcp.Tool) => {
  const ui = isRecord(tool._meta?.ui) ? tool._meta.ui : {}
  // `_meta["ui/resourceUri"]` is the extension's deprecated spelling, which servers still send.
  const uri = typeof ui.resourceUri === "string" ? ui.resourceUri : tool._meta?.["ui/resourceUri"]
  return {
    resourceUri: typeof uri === "string" && uri.startsWith("ui://") ? uri : undefined,
    visibility: Array.isArray(ui.visibility) ? ui.visibility : ["model", "app"],
  }
}

// Only media the read tool also accepts is sent inline; other types would fail request lowering on every later turn.
const toContent = Effect.fnUntraced(function* (part: Mcp.ToolResultContent, toolOutput: ToolOutput.Interface) {
  if (part.type === "text") return { type: "text" as const, text: part.text }
  const mime = Mime.essence(part.mimeType)
  if (ReadToolFileSystem.MEDIA_MIMES.has(mime))
    // Send the bare type: request lowering and capability checks match it exactly, so parameters would fail every turn.
    return { type: "file" as const, uri: `data:${mime};base64,${part.data}`, mime }
  const bytes = Buffer.from(part.data, "base64")
  const label = part.uri ?? "content"
  if (Mime.isTextual(mime))
    return { type: "text" as const, text: `[Resource ${label} (${part.mimeType})]\n${bytes.toString("utf8")}` }
  const ext = extension(mime)
  const file = yield* toolOutput.save(bytes, ext ? `.${ext}` : "")
  return {
    type: "text" as const,
    text: `[Binary resource ${label} (${part.mimeType}, ${bytes.byteLength} bytes) saved to ${file}]`,
  }
})

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Tool.node, Mcp.node, Bus.node, Permission.node, ToolOutput.node, SessionStore.node, Flag.node],
})
