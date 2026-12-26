import { Bus } from "@openrho/core/bus"
import { Guard } from "@openrho/core/guard"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { AppConnections } from "@openrho/core/mcp/app-connections"
import { Mcp } from "@openrho/core/mcp/index"
import { McpMay } from "@openrho/core/mcp/may"
import { PtyTicket } from "@openrho/core/pty/ticket"
import { RhoChat } from "@openrho/core/rho/chat"
import { ChatConnectors } from "@openrho/core/rho/chat-connectors"
import { McpTool } from "@openrho/core/tool/mcp"
import { Session } from "@openrho/core/session"
import { ForbiddenError, McpServerNotFoundError, SessionNotFoundError } from "@openrho/protocol/errors"
import { PTY_CONNECT_TOKEN_HEADER, PTY_CONNECT_TOKEN_HEADER_VALUE } from "@openrho/protocol/groups/pty"
import { Effect, Queue } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Socket } from "effect/socket"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"
import { ServerAuth } from "../auth"
import { CorsConfig, isAllowedRequestOrigin } from "../cors"
import { authorizedRequest } from "../middleware/authorization"
import { locationErrors, requestRef, response } from "../location"
import { holdLocation, type Outbound, runPtySocket } from "./pty-socket"
import { missingSession } from "./session-error"

const notFound = <A, R>(effect: Effect.Effect<A, Mcp.NotFoundError, R>) =>
  effect.pipe(Effect.mapError((error) => new McpServerNotFoundError({ server: error.server, message: error.message })))

const refused = (error: McpTool.AppRefusedError) => new ForbiddenError({ message: error.message })

export const McpHandler = HttpApiBuilder.group(Api, "server.mcp", (handlers) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const cors = yield* CorsConfig
    const tickets = yield* PtyTicket.Service
    const devices = yield* PairedDevices.Service
    const auth = yield* ServerAuth.Config
    const guard = yield* Guard.Service
    const bus = yield* Bus.Service
    const sessions = yield* Session.Service
    const chats = yield* ChatConnectors.Service

    return handlers
      .handle(
        "mcp.list",
        Effect.fnUntraced(function* () {
          return yield* response(McpMay.list().pipe(Effect.provideService(Guard.Service, guard)))
        }),
      )
      .handle(
        "mcp.add",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* service.add(ctx.params.server, ctx.payload.config)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.may",
        Effect.fnUntraced(function* (ctx) {
          yield* notFound(McpMay.choose(ctx.params.server, ctx.payload.may)).pipe(
            Effect.provideService(Guard.Service, guard),
            Effect.provideService(Bus.Service, bus),
          )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.probe",
        Effect.fnUntraced(function* (ctx) {
          if (yield* PairedDevices.Current)
            return yield* new ForbiddenError({ message: "Only the computer itself can try a connector" })
          const service = yield* Mcp.Service
          return yield* service.probe(ctx.payload.config)
        }),
      )
      .handle(
        "mcp.remove",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.remove(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.connect",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.connect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.disconnect",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.disconnect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.resource.catalog",
        Effect.fnUntraced(function* () {
          const service = yield* Mcp.Service
          return yield* response(service.resourceCatalog())
        }),
      )
      .handle(
        "mcp.app.resource",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* McpTool.Service
          return yield* response(
            service
              .appResource({ sessionID: ctx.payload.sessionID, server: ctx.params.server, uri: ctx.payload.uri })
              .pipe(
                Effect.catchTags({
                  "McpTool.AppRefusedError": (error) => Effect.fail(refused(error)),
                  "Session.NotFoundError": (error) => Effect.fail(missingSession(error)),
                  "MCP.NotFoundError": (error) =>
                    Effect.fail(new McpServerNotFoundError({ server: error.server, message: error.message })),
                }),
              ),
          )
        }),
      )
      .handle(
        "mcp.app.call",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* McpTool.Service
          return yield* response(
            service
              .appCall({
                sessionID: ctx.payload.sessionID,
                server: ctx.params.server,
                name: ctx.payload.name,
                args: ctx.payload.arguments ?? {},
              })
              .pipe(
                Effect.catchTags({
                  "McpTool.AppRefusedError": (error) => Effect.fail(refused(error)),
                  "Session.NotFoundError": (error) => Effect.fail(missingSession(error)),
                }),
              ),
          )
        }),
      )
      .handle(
        "mcp.app.connections",
        Effect.fnUntraced(function* (ctx) {
          return yield* response(
            (ctx.payload.start ? AppConnections.start : AppConnections.look)(ctx.params.server, ctx.payload.apps).pipe(
              Effect.catchTags({
                "MCP.NotFoundError": (error) =>
                  Effect.fail(new McpServerNotFoundError({ server: error.server, message: error.message })),
                "MCP.ToolCallError": (error) => Effect.fail(new ForbiddenError({ message: error.message })),
              }),
            ),
          )
        }),
      )
      .handle(
        "mcp.chat.list",
        Effect.fnUntraced(function* (ctx) {
          return yield* response(
            RhoChat.choices(ctx.query.sessionID ? yield* chats.on(ctx.query.sessionID) : new Set()),
          )
        }),
      )
      .handle(
        "mcp.chat.set",
        Effect.fnUntraced(function* (ctx) {
          const session = yield* sessions.get(ctx.payload.sessionID).pipe(Effect.mapError(missingSession))
          // Only a chat of the Chat side has connectors of its own; a Code session never does.
          if (session.agent !== RhoChat.agentID)
            return yield* new SessionNotFoundError({
              sessionID: ctx.payload.sessionID,
              message: `Session not found: ${ctx.payload.sessionID}`,
            })
          yield* chats.set(ctx.payload.sessionID, ctx.payload.server, ctx.payload.on)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.clientToken",
        Effect.fnUntraced(function* (ctx) {
          // The custom header forces a CORS preflight, so cross-origin pages cannot mint tickets.
          if (
            ctx.headers[PTY_CONNECT_TOKEN_HEADER] !== PTY_CONNECT_TOKEN_HEADER_VALUE ||
            !isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors)
          )
            return yield* new ForbiddenError({ message: "Invalid client MCP connect token request" })
          const location = yield* Location.Service
          return yield* response(
            tickets
              .issue({
                mcpClient: ctx.query.name,
                directory: location.directory,
                workspaceID: location.workspaceID,
              })
              .pipe(Effect.tap((issued) => devices.lend(issued.ticket))),
          )
        }),
      )
      .handleRaw(
        "mcp.client",
        Effect.fn("McpHandler.client")(function* (ctx) {
          if (!isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors))
            return HttpServerResponse.empty({ status: 403 })

          const name = ctx.query.name
          const ref = LocationServiceMap.canonical(requestRef(ctx.request))
          if (
            ctx.query.ticket &&
            !(yield* tickets.consume({
              ticket: ctx.query.ticket,
              mcpClient: name,
              directory: ref.directory,
              workspaceID: ref.workspaceID,
            }))
          )
            return HttpServerResponse.empty({ status: 403 })
          if (!ctx.query.ticket && ServerAuth.required(auth) && !(yield* authorizedRequest(ctx.request, auth)))
            return HttpServerResponse.empty({ status: 401 })

          return yield* Effect.gen(function* () {
            const mcp = yield* Mcp.Service
            const { McpSocketClient } = yield* Effect.promise(() => import("@openrho/core/mcp/socket-client"))
            const socket = yield* Effect.orDie(ctx.request.upgrade)
            const outbox = yield* Queue.unbounded<Outbound>()
            yield* holdLocation(outbox)
            const state = { attached: false, disconnected: false }
            const transport = McpSocketClient.make({
              send: (text) => Queue.offerUnsafe(outbox, text),
              // A failed attach closes the transport before reporting the error; ignore that close so the
              // socket closes with 1011 below instead of a normal 1000.
              close: (code, reason) => {
                if (state.attached) Queue.offerUnsafe(outbox, new Socket.CloseEvent(code, reason))
              },
            })
            const decoder = new TextDecoder()
            // The attachment lives in this scope, so it ends with the socket.
            yield* mcp.attach(name, transport).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  state.attached = true
                }),
              ),
              Effect.catch((error) =>
                state.disconnected
                  ? Effect.logInfo("client MCP disconnected during initialize", { name, error: error.message })
                  : Effect.logError("client MCP attach failed", { name, error: error.message }).pipe(
                      Effect.andThen(
                        Effect.sync(() => Queue.offerUnsafe(outbox, new Socket.CloseEvent(1011, "attach failed"))),
                      ),
                    ),
              ),
              Effect.forkScoped,
            )
            yield* runPtySocket({
              socket,
              outbox,
              // Frames should be text, but binary frames are accepted and decoded as UTF-8.
              onMessage: (message) =>
                Effect.sync(() => transport.deliver(typeof message === "string" ? message : decoder.decode(message))),
              detach: () => {
                state.disconnected = true
                transport.ended()
              },
            })
            return HttpServerResponse.empty()
          }).pipe(Effect.scoped, Effect.provide(locations.get(ref)), locationErrors)
        }),
      )
  }),
)
