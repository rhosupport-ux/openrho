import { EOL } from "node:os"
import { Service } from "@openrho/client/effect/service"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { ServiceConfig } from "../../../services/service-config"
import { remoteFacts } from "../pair"

export default Runtime.handler(
  Commands.commands.service.commands.set,
  Effect.fn("cli.service.set")(function* (input) {
    // Signed out there is nothing to turn on. Then the service is asked, so a deny policy refuses first.
    if (input.key === "remote" && input.value === "true") {
      if ((yield* ServiceConfig.read()).disabled === true)
        return yield* Effect.fail(
          new Error("Remote access requires the background service; run `rho service unset disabled` first"),
        )
      if (!(yield* ServiceConfig.phone()).signedIn) return yield* Effect.fail(new Error(ServiceConfig.signInToPair))
      yield* ServiceConfig.assertRemoteAllowed()
      process.stderr.write(remoteFacts + EOL)
    }
    yield* ServiceConfig.set(input.key, input.value, Option.getOrUndefined(input.nestedValue))
    // Ending the old tunnel ends its service, and the phone needs one that runs.
    if (input.key === "remote" && input.value === "true") yield* Service.ensure(yield* ServiceConfig.options())
  }),
)
