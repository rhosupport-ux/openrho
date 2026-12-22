import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { ServiceConfig } from "../../../services/service-config"

export default Runtime.handler(
  Commands.commands.service.commands.set,
  Effect.fn("cli.service.set")(function* (input) {
    // Ask the service first, so a deny policy refuses before the tunnel is set up.
    if (input.key === "remote" && input.value === "true") {
      if ((yield* ServiceConfig.read()).disabled === true)
        return yield* Effect.fail(
          new Error("Remote access requires the background service; run `rho service unset disabled` first"),
        )
      yield* ServiceConfig.assertRemoteAllowed()
    }
    yield* ServiceConfig.set(input.key, input.value, Option.getOrUndefined(input.nestedValue))
  }),
)
