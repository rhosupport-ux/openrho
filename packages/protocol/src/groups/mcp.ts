import { Mcp } from "@openrho/schema/mcp"
import { Location } from "@openrho/schema/location"
import { PtyTicket } from "@openrho/schema/pty-ticket"
import { Session } from "@openrho/schema/session"
import { Context, Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, LocationNotFoundError, McpServerNotFoundError, SessionNotFoundError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"
import { PTY_CONNECT_TICKET_QUERY, PTY_CONNECT_TOKEN_HEADER, PTY_CONNECT_TOKEN_HEADER_VALUE } from "./pty.js"

export const MCP_CLIENT_PATH = "/api/experimental/client-mcp"

export function hasMcpClientTicketURL(url: URL) {
  return url.pathname === MCP_CLIENT_PATH && !!url.searchParams.get(PTY_CONNECT_TICKET_QUERY)
}

const McpClientQuery = Schema.Struct({
  ...LocationQuery.fields,
  name: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]+$/)).annotateKey({
    description: "Name of the MCP server the client hosts.",
  }),
})

export const makeMcpGroup = <LocationId extends HttpApiMiddleware.AnyId, LocationService>(
  locationMiddleware: Context.Key<LocationId, LocationService>,
) =>
  HttpApiGroup.make("server.mcp")
    .add(
      HttpApiEndpoint.get("mcp.list", "/api/mcp", {
        query: LocationQuery,
        success: Location.response(Schema.Array(Mcp.Server)),
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "mcp.list",
            summary: "List MCP servers",
            description: "Retrieve configured MCP servers and their connection status.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.put("mcp.add", "/api/experimental/mcp/:server", {
        params: { server: Schema.String },
        query: LocationQuery,
        // Wrapped in a struct because the client codegen flattens payload fields and cannot
        // represent a top-level union payload.
        payload: Schema.Struct({ config: Mcp.ServerConfig }),
        success: HttpApiSchema.NoContent,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.add",
            summary: "Add MCP server",
            description: "Add an MCP server at runtime or replace an existing one, connecting it immediately.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.delete("mcp.remove", "/api/experimental/mcp/:server", {
        params: { server: Schema.String },
        query: LocationQuery,
        success: HttpApiSchema.NoContent,
        error: McpServerNotFoundError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.remove",
            summary: "Remove MCP server",
            description: "Stop an MCP server and remove it from the runtime set until restart.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.put("mcp.may", "/api/experimental/mcp/:server/may", {
        params: { server: Schema.String },
        query: LocationQuery,
        payload: Schema.Struct({ may: Mcp.Choice }),
        success: HttpApiSchema.NoContent,
        error: McpServerNotFoundError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.may",
            summary: "Choose what an MCP server may do",
            description:
              "Let a connector work unasked, have it asked before each use, or let no agent use it. Every earlier yes about it is taken back. Sending and deleting are asked either way.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.probe", "/api/experimental/mcp-probe", {
        query: LocationQuery,
        payload: Schema.Struct({ config: Mcp.ServerConfig }),
        success: Schema.Union([
          Schema.Struct({ type: Schema.Literal("works"), tools: Schema.Array(Schema.String) }),
          Schema.Struct({ type: Schema.Literal("sign-in") }),
          Schema.Struct({ type: Schema.Literal("failed"), message: Schema.String }),
        ]).annotate({ identifier: "Mcp.Probed" }),
        error: ForbiddenError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.probe",
            summary: "Try an MCP server",
            description:
              "Connect once to a server that is not added and answer with its tools. Nothing is kept. Only for the computer itself, never a paired device: a command given here runs.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.connect", "/api/experimental/mcp/:server/connect", {
        params: { server: Schema.String },
        query: LocationQuery,
        success: HttpApiSchema.NoContent,
        error: McpServerNotFoundError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.connect",
            summary: "Connect MCP server",
            description: "Connect an MCP server at runtime, overriding a disabled configuration until restart.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.disconnect", "/api/experimental/mcp/:server/disconnect", {
        params: { server: Schema.String },
        query: LocationQuery,
        success: HttpApiSchema.NoContent,
        error: McpServerNotFoundError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.disconnect",
            summary: "Disconnect MCP server",
            description: "Disconnect an MCP server at runtime, removing its tools until reconnected.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("mcp.resource.catalog", "/api/mcp/resource", {
        query: LocationQuery,
        success: Location.response(Mcp.ResourceCatalog),
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "mcp.resource.catalog",
            summary: "List MCP resources",
            description: "Retrieve resources and resource templates from connected MCP servers.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.app.resource", "/api/experimental/mcp/:server/app/resource", {
        params: { server: Schema.String },
        query: LocationQuery,
        payload: Schema.Struct({
          sessionID: Session.ID.annotateKey({ description: "Session the view is shown in." }),
          uri: Schema.String,
        }),
        success: Location.response(Mcp.ResourceContent),
        error: [McpServerNotFoundError, SessionNotFoundError, ForbiddenError],
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.app.resource",
            summary: "Read MCP App resource",
            description:
              "Read a resource of an MCP server for its MCP App's view shown in a Session, such as the view's own ui:// document. Resources other than ui:// ones are asked for as the read_mcp_resource tool asks. Requires the mcp_apps flag. Experimental: may change without compatibility guarantees.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.app.call", "/api/experimental/mcp/:server/app/call", {
        params: { server: Schema.String },
        query: LocationQuery,
        payload: Schema.Struct({
          sessionID: Session.ID.annotateKey({ description: "Session the view is shown in." }),
          name: Schema.String.annotateKey({ description: "The tool's name on the server." }),
          arguments: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optional),
        }),
        success: Location.response(Mcp.AppCallResult),
        error: [SessionNotFoundError, ForbiddenError],
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.app.call",
            summary: "Call MCP tool from an MCP App",
            description:
              "Call a tool of an MCP server for its MCP App's view shown in a Session, asking for permission as the model's call of the tool would. Only tools the server lets its app call run; a failed call returns a result with isError. Requires the mcp_apps flag. Experimental: may change without compatibility guarantees.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.app.connections", "/api/experimental/mcp/:server/app/connections", {
        params: { server: Schema.String },
        query: LocationQuery,
        payload: Schema.Struct({
          apps: Schema.Array(Schema.String).annotateKey({ description: "The apps' names at the connector." }),
          start: Schema.Boolean.annotateKey({
            description: "Start a connection for these apps. Only for the person's own click; false only looks.",
          }),
        }),
        success: Location.response(Schema.Array(Mcp.AppConnection)),
        error: [McpServerNotFoundError, ForbiddenError],
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.app.connections",
            summary: "Check a person's app connections",
            description:
              "Look whether a person's apps are connected at a connector, which changes nothing there; an app the connector does not speak of is left out. With start, begin connecting them and answer the page where the person says yes. It calls no other tool. Experimental: may change without compatibility guarantees.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("mcp.chat.list", "/api/experimental/chat-connectors", {
        query: Schema.Struct({ ...LocationQuery.fields, sessionID: Schema.optional(Session.ID) }),
        success: Location.response(
          Schema.Struct({
            connectors: Schema.Array(Mcp.ChatConnector),
            most: Schema.Finite.annotateKey({
              description: "Above this many tokens the chat finds the tools instead of naming them.",
            }),
            finding: Schema.Finite.annotateKey({ description: "What finding them adds to every step instead." }),
          }),
        ),
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.chat.list",
            summary: "List a chat's connectors",
            description:
              "The person's connectors as a chat of the Chat side has them, and what each adds to every step. Without a session, as a new chat has them. Experimental: may change without compatibility guarantees.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.chat.set", "/api/experimental/chat-connectors", {
        query: LocationQuery,
        payload: Schema.Struct({ sessionID: Session.ID, server: Schema.String, on: Schema.Boolean }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.chat.set",
            summary: "Turn a connector on or off in a chat",
            description:
              "For one chat of the Chat side only. Experimental: may change without compatibility guarantees.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("mcp.clientToken", `${MCP_CLIENT_PATH}/token`, {
        query: McpClientQuery,
        headers: Schema.Struct({
          [PTY_CONNECT_TOKEN_HEADER]: Schema.optional(Schema.String).annotateKey({
            description: `Must be ${PTY_CONNECT_TOKEN_HEADER_VALUE}; requests without it are refused.`,
          }),
        }),
        success: Location.response(PtyTicket.ConnectToken),
        error: ForbiddenError,
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.client.token",
            summary: "Create client MCP WebSocket token",
            description:
              "Create a short-lived single-use ticket for opening a client MCP WebSocket connection from a browser.",
          }),
        ),
    )
    // The client handler checks origin and ticket before it boots the location itself.
    .middleware(locationMiddleware)
    .add(
      HttpApiEndpoint.get("mcp.client", MCP_CLIENT_PATH, {
        query: Schema.Struct({
          ...McpClientQuery.fields,
          [PTY_CONNECT_TICKET_QUERY]: Schema.optional(Schema.String).annotateKey({
            description:
              "Single-use ticket from experimental.mcp.client.token, which authorizes the connection without the usual credentials.",
          }),
        }),
        success: Schema.Boolean,
        error: [ForbiddenError, LocationNotFoundError],
      })
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.mcp.client",
            summary: "Attach client MCP server",
            description:
              "Upgrade to a WebSocket over which the client hosts an MCP server named after `name`; its tools stay available while the socket is open. One JSON-RPC message per text frame. Experimental: may change without compatibility guarantees.",
            transform: (operation) => ({ ...operation, "x-websocket": true }),
          }),
        ),
    )
    .annotateMerge(OpenApi.annotations({ title: "mcp", description: "MCP server and resource routes." }))
