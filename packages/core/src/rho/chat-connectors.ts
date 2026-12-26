export * as ChatConnectors from "./chat-connectors.js"

import { SessionEvent } from "@openrho/schema/session-event"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { Bus } from "../bus.js"
import { KV } from "../kv.js"
import type { Mcp } from "../mcp/index.js"
import { estimateTokens } from "../session/context-usage-classify.js"

/**
 * Which connectors a chat of the Chat side may use. None in a new one: what is on is sent with every step and uses up
 * the free amount sooner, so the person turns it on for this chat. The Code side has all of them and never looks here.
 */
export interface Interface {
  readonly on: (sessionID: string) => Effect.Effect<ReadonlySet<string>>
  readonly set: (sessionID: string, server: string, on: boolean) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/RhoChatConnectors") {}

const key = (sessionID: string) => `rho-chat:connectors:${sessionID}`
const decode = Schema.decodeUnknownOption(Schema.Array(Schema.String))

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const bus = yield* Bus.Service

    const on = Effect.fn("ChatConnectors.on")(function* (sessionID: string) {
      return new Set(Option.getOrElse(decode(yield* kv.get(key(sessionID))), () => []))
    })

    // A deleted chat is deleted here too.
    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) => kv.remove(key(event.data.sessionID))),
      Effect.forkScoped({ startImmediately: true }),
    )

    return Service.of({
      on,
      set: Effect.fn("ChatConnectors.set")(function* (sessionID, server, wanted) {
        const now = new Set(yield* on(sessionID))
        if (wanted) now.add(server)
        else now.delete(server)
        yield* now.size ? kv.set(key(sessionID), [...now].toSorted()) : kv.remove(key(sessionID))
      }),
    })
  }),
)

/** What a connector's tools add to every step while they are on, in tokens. */
export const weigh = (server: string, tools: ReadonlyArray<Mcp.Tool>) =>
  estimateTokens(
    JSON.stringify(
      tools
        .filter((tool) => tool.server === server)
        .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })),
    ).length,
  )

export const node = makeGlobalNode({ service: Service, layer, deps: [KV.node, Bus.node] })
