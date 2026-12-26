export * as ConfigMcpPlugin from "./mcp.js"

import path from "node:path"
import { define } from "@openrho/plugin/effect/plugin"
import { Document, type Entry } from "@openrho/schema/config"
import type { ServerConfig } from "@openrho/schema/mcp"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Effect, Stream } from "effect"
import { Config } from "../../config.js"
import { Location } from "../../location.js"
import { Mcp } from "../../mcp/index.js"
import { ConfigDiscovery } from "../discovery.js"

export const Plugin = define({
  id: "openrho.config.mcp",
  effect: Effect.fn(function* (ctx) {
    yield* register(ctx.event.subscribe({ types: ["config.updated"] }))
  }),
})

export const register = Effect.fn("ConfigMCPPlugin.register")(function* (
  events: Stream.Stream<{ readonly type: string }, unknown>,
) {
  const config = yield* Config.Service
  const mcp = yield* Mcp.Service
  const global = yield* Global.Service
  const location = yield* Location.Service
  const loaded = { entries: [] as Entry[] }

  yield* events.pipe(
    Stream.filter((event) => event.type === "config.updated"),
    Stream.runForEach(() =>
      config.entries().pipe(
        Effect.tap((entries) => Effect.sync(() => (loaded.entries = entries))),
        Effect.andThen(mcp.reload()),
        Effect.catchCause((cause) => Effect.logError("failed to reload MCP config", { cause })),
      ),
    ),
    Effect.ignore,
    Effect.forkScoped({ startImmediately: true }),
  )

  // Where a server from these settings belongs: the person's own run in their home folder, a project's in the folder
  // that holds its settings. Settings from anywhere else say nothing about a place.
  const placeOf = (document: Document): Mcp.Place | undefined => {
    if (document.writable || (document.path && path.dirname(document.path) === global.config))
      return { directory: global.home, project: false }
    if (!document.path) return
    const folder = path.dirname(document.path)
    const directory = ConfigDiscovery.folders.includes(path.basename(folder)) ? path.dirname(folder) : folder
    return FSUtil.contains(directory, location.directory) ? { directory, project: true } : undefined
  }

  // Subscribe before the initial load so updates racing it trigger a rebuild.
  loaded.entries = yield* config.entries()
  yield* mcp.transform((editor) => {
    const documents = loaded.entries.filter((entry): entry is Document => entry.type === "document")
    // Global timeout defaults merge in config order; each server can override them.
    const timeout = Object.assign(
      {},
      ...documents.flatMap((entry) => (entry.info.mcp?.timeout ? [entry.info.mcp.timeout] : [])),
    )
    const servers = new Map<string, { readonly server: ServerConfig; readonly document: Document }>()
    for (const document of documents) {
      for (const [name, server] of Object.entries(document.info.mcp?.servers ?? {})) {
        servers.set(name, { server, document })
      }
    }
    for (const [name, { server, document }] of servers) {
      if (editor.get(name)) continue
      // Only the person's own settings are written to, so a server there is one they added. A project can list any.
      const own = documents.some((document) => {
        const listed = document.writable ? document.info.mcp?.servers?.[name] : undefined

        return listed?.type === "remote" && server.type === "remote" && listed.url === server.url
      })
      editor.set(name, { ...server, timeout: { ...timeout, ...server.timeout } }, { own, place: placeOf(document) })
    }
  })
})
