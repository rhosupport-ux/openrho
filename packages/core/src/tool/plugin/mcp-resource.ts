export * as McpResourceTools from "./mcp-resource.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { Config } from "../../config.js"
import { Mcp } from "../../mcp/index.js"
import { McpMay } from "../../mcp/may.js"
import { Permission } from "../../permission.js"
import { Mime } from "../../mime.js"
import { ReadToolFileSystem } from "../read-filesystem.js"

export const Plugin = {
  id: "openrho.tools.mcp-resources",
  effect: Effect.fn("McpResourceTools.Plugin")(function* (ctx: Context) {
    const mcp = yield* Mcp.Service
    const permission = yield* Permission.Service
    const config = yield* Config.Service

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name: "list_mcp_resources",
          options: { namespace: "openrho", codemode: { idempotent: true } },
          description:
            "List documents, records, and other data exposed by MCP servers. Use this when the user refers to something that is not a local file, such as a URI with a custom scheme, then load a match with read_mcp_resource. Each entry names the server to read it from. Templates are resources addressed by a parameter such as a record ID; fill in the uriTemplate placeholders before reading.",
          input: Schema.Struct({
            server: Schema.optionalKey(
              Schema.String.annotate({ description: "MCP server name as configured. Omit to list every server." }),
            ),
          }),
          output: Schema.Struct({
            resources: Schema.Array(Mcp.Resource),
            templates: Schema.Array(Mcp.ResourceTemplate),
          }),
          execute: (input, context) =>
            Effect.gen(function* () {
              // One the person set to Never is left out, so that the others are still listed.
              const rules = yield* McpMay.rules().pipe(Effect.provideService(Config.Service, config))
              // Listing every server checks each server name so per-server rules still apply.
              const names = (yield* mcp.servers()).map((server) => server.name)
              // So is one that a rule of the agent's own refuses: one no must not fail the whole list.
              const listed = (server: string) =>
                permission
                  .assertNotDenied({
                    action: "openrho_list_mcp_resources",
                    resources: [server],
                    ...Permission.invocation(context),
                  })
                  .pipe(
                    Effect.as(true),
                    Effect.catchTag("Permission.BlockedError", () => Effect.succeed(false)),
                  )
              const servers =
                input.server === undefined
                  ? yield* Effect.filter(
                      names.filter((name) => McpMay.of(name, names, rules) !== "never"),
                      listed,
                    )
                  : [input.server]
              yield* permission.assert({
                action: "openrho_list_mcp_resources",
                resources: servers,
                save: servers,
                metadata:
                  input.server === undefined
                    ? {}
                    : { server: input.server, connector: { server: input.server, tool: "list resources" } },
                ...Permission.invocation(context),
              })
              const catalog =
                input.server === undefined
                  ? yield* mcp.resourceCatalog()
                  : yield* mcp.resources({ server: input.server })
              // MCP App views (`ui://`) are UI for the client to render, not content for the model.
              return {
                output: {
                  resources: catalog.resources.filter(
                    (resource) => servers.includes(resource.server) && !resource.uri.startsWith("ui://"),
                  ),
                  templates: catalog.templates.filter(
                    (template) => servers.includes(template.server) && !template.uriTemplate.startsWith("ui://"),
                  ),
                },
              }
            }).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })
        editor.add({
          name: "read_mcp_resource",
          options: { namespace: "openrho", codemode: { idempotent: true } },
          description:
            "Read one MCP resource by server and URI. Not for local files. Always return the full contents rather than slicing or filtering them; oversized output is truncated automatically and the full content is saved to a file you can read. Images and PDFs are shown to you directly.",
          input: Schema.Struct({
            server: Schema.String.annotate({
              description: "The server field of the discovered resource.",
            }),
            uri: Schema.String.annotate({
              description: "Exact resource URI from discovery, an expanded uriTemplate, or the user.",
            }),
          }),
          output: Mcp.ResourceContent,
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert({
                action: "openrho_read_mcp_resource",
                resources: [`${input.server}:${input.uri}`],
                save: [`${input.server}:*`],
                metadata: {
                  server: input.server,
                  uri: input.uri,
                  connector: { server: input.server, tool: "read resource" },
                },
                ...Permission.invocation(context),
              })
              const resource = yield* mcp.readResource(input)
              if (!resource)
                return yield* new ToolFailure({
                  message: `MCP server "${input.server}" is not connected or does not expose resources`,
                })
              return {
                // A part's `_meta` is for MCP App hosts, such as a view's CSP, not for the model.
                output: { ...resource, contents: resource.contents.map(({ _meta: _, ...part }) => part) },
                content: resource.contents.flatMap((part) => {
                  if (part.type !== "blob" || part.mimeType === undefined) return []
                  const mime = Mime.essence(part.mimeType)
                  return ReadToolFileSystem.MEDIA_MIMES.has(mime)
                    ? [{ type: "file" as const, uri: `data:${mime};base64,${part.blob}`, mime }]
                    : []
                }),
              }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure
                  ? error
                  : new ToolFailure({
                      message: `Unable to read MCP resource ${input.server}:${input.uri}: ${error.message}`,
                      error,
                    }),
              ),
            ),
        })
      })
      .pipe(Effect.orDie)
  }),
}
