import { expect } from "bun:test"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { createRoutes } from "../src/routes"
import { pluginsLoaded } from "./fixture/routes"

it.live(
  "a provider's list is asked for again, and a provider that is not there is said to be missing",
  () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped("openrho-models-again-")
      const context = yield* Layer.build(
        createRoutes({
          password: "secret",
          database: { path: ":memory:" },
          models: { fetch: false },
          fs: { filewatcher: false },
          config: {
            directory: tmp.path,
            project: false,
            content: JSON.stringify({ providers: { deepseek: { settings: { baseURL: "http://127.0.0.1:9/v1" } } } }),
          },
        }).pipe(Layer.provide(HttpServer.layerServices)),
      )
      const handler = Context.get(context, HttpRouter.HttpRouter)
        .asHttpEffect()
        .pipe(HttpEffect.toWebHandlerWith(context))
      const again = (providerID: string) =>
        Effect.promise(async (signal) => {
          const url = new URL(`/api/experimental/provider/models-again/${providerID}`, "http://openrho.local")
          url.searchParams.set("location[directory]", tmp.path)
          const response = await handler(
            new Request(url, {
              method: "POST",
              headers: { authorization: `Basic ${btoa("opencode:secret")}` },
              signal,
            }),
          )
          return response.status
        })

      yield* pluginsLoaded(context, tmp.path)
      expect(yield* again("deepseek")).toBe(204)
      expect(yield* again("nobody-goes-by-this")).toBe(404)
    }),
  60_000,
)
