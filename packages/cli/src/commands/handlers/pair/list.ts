import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { formatPaired, pairClient } from "./common"

export default Runtime.handler(
  Commands.commands.pair.commands.list,
  Effect.fn("cli.pair.list")(function* () {
    const client = yield* pairClient()
    const paired = yield* Effect.tryPromise({ try: () => client.server.paired(), catch: (cause) => cause })
    process.stdout.write(formatPaired(paired) + EOL)
  }),
)
