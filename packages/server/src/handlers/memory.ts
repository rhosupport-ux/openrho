import { Location } from "@opencode/core/location"
import { SessionMemory } from "@opencode/core/rho/memory"
import { ServiceUnavailableError } from "@opencode/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { join } from "node:path"
import { Api } from "../api"
import { response } from "../location"

export const MemoryHandler = HttpApiBuilder.group(Api, "server.memory", (handlers) =>
  Effect.gen(function* () {
    const memory = yield* SessionMemory.Service
    const use = <A>(run: (store: SessionMemory.Store) => A) => {
      const store = memory.store
      return store
        ? SessionMemory.action(() => run(store)).pipe(
            Effect.mapError((error) => new ServiceUnavailableError({ message: error.message, service: "memory" })),
          )
        : Effect.fail(
            new ServiceUnavailableError({ message: new SessionMemory.Unavailable().message, service: "memory" }),
          )
    }
    const status = use((store) => ({
      enabled: store.enabled(),
      folder: store.folder,
      rules: join(store.folder, "RULES.md"),
    }))
    return handlers
      .handle("memory.get", () => response(status))
      .handle("memory.update", (ctx) =>
        response(use((store) => store.setEnabled(ctx.payload.enabled)).pipe(Effect.andThen(status))),
      )
      .handle("memory.forget", () =>
        response(
          Effect.gen(function* () {
            const location = yield* Location.Service
            const key = SessionMemory.projectKey(location.project.id, location.directory)
            return { erased: yield* use((store) => store.forget(key)) }
          }),
        ),
      )
  }),
)
