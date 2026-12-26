import { OpenRho } from "@openrho/client"
import { Service } from "@openrho/client/effect/service"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { ServerConnection } from "../../../services/server-connection"
import { errorMessage } from "../../../util/error"

export default Runtime.handler(
  Commands.commands.mcp.commands.sharing,
  Effect.fn("cli.mcp.sharing")(
    function* (input) {
      const { endpoint } = yield* ServerConnection.resolve()
      const client = OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
      const { enabled } = yield* Effect.tryPromise({
        try: () =>
          input.action === "status"
            ? client.experimental.sharing.get()
            : client.experimental.sharing.update({ enabled: input.action === "on" }),
        catch: (cause) => cause,
      })
      process.stdout.write(
        enabled
          ? "Other agents on this computer can use OpenRho. They start it with: mcp serve\n"
          : "Other agents on this computer cannot use OpenRho.\n",
      )
    },
    Effect.catch((error) =>
      Effect.sync(() => {
        process.stderr.write(errorMessage(error) + "\n")
        process.exitCode = 1
      }),
    ),
  ),
)
