import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { findPaired, pairClient } from "./common"

export default Runtime.handler(
  Commands.commands.pair.commands.remove,
  Effect.fn("cli.pair.remove")(function* (input: Runtime.Input<typeof Commands.commands.pair.commands.remove>) {
    const client = yield* pairClient()
    const paired = yield* Effect.tryPromise({ try: () => client.server.paired(), catch: (cause) => cause })
    const device = findPaired(paired, input.device)
    if (device instanceof Error) {
      process.stderr.write(device.message + EOL)
      process.exitCode = 1
      return
    }
    yield* Effect.tryPromise({ try: () => client.server.unpair({ deviceID: device.id }), catch: (cause) => cause })
    process.stdout.write(
      [
        `Removed ${device.name}. What it had open has ended.`,
        "If someone may have used it, change the password too: `rho service unset password`, then `rho service start`.",
        "A phone that signed in with your RHOBEAR account is signed out at https://api.rhobear.ai/account#devices.",
      ].join(EOL) + EOL,
    )
  }),
)
