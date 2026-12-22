import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/effect/service"
import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"
import { errorMessage } from "../../util/error"

export default Runtime.handler(
  Commands.commands.memory,
  Effect.fn("cli.memory")(
    function* (input) {
      const connection = yield* ServerConnection.resolve()
      const client = OpenCode.make({ baseUrl: connection.endpoint.url, headers: Service.headers(connection.endpoint) })
      const location = { directory: process.cwd() }
      const request = <A>(run: (signal: AbortSignal) => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (cause) => cause })

      if (input.action === "forget-project") {
        const result = yield* request((signal) => client.experimental.memory.forget({ location }, { signal }))
        process.stdout.write(
          `Project memory erased (${result.data.erased} passages). Its earlier sessions will not be indexed again.\n`,
        )
        return
      }
      const status = yield* request((signal) =>
        input.action === "status"
          ? client.experimental.memory.get({ location }, { signal })
          : client.experimental.memory.update({ location, enabled: input.action === "on" }, { signal }),
      )
      process.stdout.write(
        `Local memory is ${status.data.enabled ? "on" : "off"}.\nFolder: ${status.data.folder}\nStanding rules: ${status.data.rules}\n`,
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
