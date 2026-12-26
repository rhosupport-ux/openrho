import { OpenRho } from "@openrho/client"
import { Service } from "@openrho/client/effect/service"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { waitForPlugins } from "../../../services/plugin-startup"
import { ServerConnection } from "../../../services/server-connection"
import type { Options } from "../../../steer/server"

export default Runtime.handler(
  Commands.commands.mcp.commands.serve,
  Effect.fn("cli.mcp.serve")(function* () {
    const { steer } = yield* Effect.promise(() => import("../../../steer"))
    const context = yield* Effect.context<Effect.Services<ReturnType<typeof ServerConnection.resolve>>>()
    // Looked up for every call: an update or a quit replaces the service while the other agent keeps running.
    const connect = () =>
      Effect.runPromiseWith(context)(
        ServerConnection.resolve().pipe(
          Effect.map(({ endpoint }) => OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })),
        ),
      )
    const ready: Options["ready"] = (client, directory) => Effect.runPromise(waitForPlugins(client, directory))
    // Stdout belongs to the protocol. Ends when the other agent closes stdin.
    yield* Effect.promise((signal) => steer({ connect, ready }, signal))
  }),
)
