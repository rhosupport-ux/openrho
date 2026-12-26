export * as CodeModeApi from "./api.js"

import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Context, Effect, Layer } from "effect"

export interface Interface {
  readonly fetch: (request: Request) => Effect.Effect<Response, Error>
}

/** Sends a Code Mode `openrho://` request to this process's OpenRho API. The server provides the real one. */
export class Service extends Context.Service<Service, Interface>()("@openrho/CodeModeApi") {}

const failing = (message: string): Interface => ({ fetch: () => Effect.fail(new Error(message)) })

export const unavailable = failing("openrho:// URLs are unavailable in this environment.")

export const disabled = failing(
  'openrho:// URLs are off. In a local or dev build, enable them with OPENRHO_FLAGS=openrho_api or "experimental": { "openrho_api": true }.',
)

export const node = makeGlobalNode({
  service: Service,
  layer: Layer.succeed(Service, unavailable),
  deps: [],
})

/**
 * The API path and query an `openrho:///api/...` URL names, with `/api/session/current` naming the calling session.
 * Only that form is accepted: no host (which keeps `openrho://<host>/` free for reaching another server later) and
 * nothing outside `/api/`.
 */
export function path(raw: string, sessionID: string) {
  const parsed = URL.parse(raw)
  if (!parsed || !raw.startsWith("openrho:///") || !parsed.pathname.startsWith("/api/"))
    return Effect.fail(
      new TypeError(`Invalid openrho URI "${raw}": use openrho:///api/..., for example "openrho:///api/session".`),
    )
  const pathname = parsed.pathname.replace(/^\/api\/session\/current(?=\/|$)/, `/api/session/${sessionID}`)
  return Effect.succeed(`${pathname}${parsed.search}`)
}
