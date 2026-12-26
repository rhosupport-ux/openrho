import { Effect, Schema } from "effect"
import { LocalRunner } from "../../rho/local-runner.js"
import { createLocalProviderPlugin } from "./local.js"

const RemoteModel = Schema.Struct({
  id: Schema.String,
  context_length: Schema.NullOr(Schema.Int).pipe(Schema.optional),
  architecture: Schema.Struct({ input_modalities: Schema.Array(Schema.String) }).pipe(Schema.optional),
  // Once it is loaded: what it was really given, which a small computer makes less than the model was made for.
  meta: Schema.NullOr(Schema.Struct({ n_ctx: Schema.Int.pipe(Schema.optional) })).pipe(Schema.optional),
})

const Response = Schema.Struct({ data: Schema.Array(RemoteModel) })

type Input = {
  readonly find: () => Promise<{ readonly origin: string; readonly apiKey: string } | undefined>
  readonly name: (id: string) => Promise<string | undefined>
  readonly interval?: Parameters<ReturnType<typeof createLocalProviderPlugin>>[1]
}

/** OpenRho's own runner, beside Ollama and LM Studio. */
export function make(input: Input) {
  return createLocalProviderPlugin({
    id: "openrho.provider.openrho-runner",
    providerID: "openrho",
    name: "OpenRho",
    origin: "",
    find: input.find,
    discover: (client) =>
      Effect.gen(function* () {
        const response = yield* client.getJson("/v1/models", Response)
        return yield* Effect.forEach(
          response.data.toSorted((a, b) => a.id.localeCompare(b.id)),
          (model) => Effect.promise(() => input.name(model.id)).pipe(Effect.map((name) => ({ ...model, name }))),
        )
      }),
    model: (item) => ({
      id: item.id,
      name: item.name ?? item.id,
      // llama.cpp gives every model tools, by its own template or llama.cpp's.
      tools: true,
      vision: item.architecture?.input_modalities.includes("image"),
      context: item.meta?.n_ctx ?? item.context_length,
    }),
  })(undefined, input.interval)
}

export const OpenRhoRunnerPlugin = make({
  find: async () => {
    const at = await LocalRunner.ensure(LocalRunner.home())
    return at ? { origin: at.origin, apiKey: at.key } : undefined
  },
  name: async (id) => (await LocalRunner.models(LocalRunner.home())).find((model) => model.id === id)?.name,
})
