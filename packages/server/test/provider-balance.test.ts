import { expect } from "bun:test"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/schema/integration"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { createRoutes } from "../src/routes"
import { pluginsLoaded } from "./fixture/routes"

// Neither of the two is asked anything: Groq tells an ordinary key nothing, and DeepSeek's key is for a gateway here.
it.live(
  "balances are read from the keys of the asked folder",
  () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-provider-balance-")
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
    const request = (method: "GET" | "POST", route: string, body?: unknown) =>
      Effect.promise(async (signal) => {
        const url = new URL(route, "http://openrho.local")
        url.searchParams.set("location[directory]", tmp.path)
        const response = await handler(
          new Request(url, {
            method,
            headers: {
              authorization: `Basic ${btoa("opencode:secret")}`,
              ...(body === undefined ? {} : { "content-type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal,
          }),
        )
        return { status: response.status, text: await response.text() }
      })

    yield* pluginsLoaded(context, tmp.path)
    for (const integrationID of ["groq", "deepseek"])
      expect(
        (yield* request("POST", "/api/credential", { integrationID, value: { type: "key", key: "sk-made-up" } })).status,
      ).toBeLessThan(300)

    const all = yield* request("GET", "/api/experimental/provider/balances")
    const rows: { provider: string; state: string }[] = JSON.parse(all.text).data
    expect(
      rows.filter((row) => ["groq", "deepseek"].includes(row.provider)).map((row) => [row.provider, row.state]).sort(),
    ).toEqual([
      ["deepseek", "not told"],
      ["groq", "not told"],
    ])
    expect(all.text).not.toContain("sk-made-up")

    const again = yield* request("POST", "/api/experimental/provider/balance/deepseek")
    expect(JSON.parse(again.text)).toMatchObject({ provider: "deepseek", state: "not told" })
    expect(JSON.parse((yield* request("POST", "/api/experimental/provider/balance/xai")).text)).toBeNull()
  }),
  60_000,
)

// A balance read is for a key. An OAuth login has no balance address, and resolving one near its expiry refreshes the
// token: a page that only shows balances would rotate the sign-in of a provider it cannot read.
it.live(
  "a balance read does not refresh an OAuth login that has no balance address",
  () =>
  Effect.gen(function* () {
    const requests: string[] = []
    const realFetch = globalThis.fetch
    const fake = Object.assign(
      async (input: Request | string | URL, init?: RequestInit) => {
        const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init)
        requests.push(request.url)
        return new Response("not here", { status: 404 })
      },
      { preconnect: realFetch.preconnect },
    )
    globalThis.fetch = fake
    try {
      const tmp = yield* tmpdirScoped("openrho-provider-balance-oauth-")
      const context = yield* Layer.build(
        createRoutes({
          password: "secret",
          database: { path: ":memory:" },
          models: { fetch: false },
          fs: { filewatcher: false },
          fetch: fake,
          config: { directory: tmp.path, project: false },
        }).pipe(Layer.provide(HttpServer.layerServices)),
      )
      const handler = Context.get(context, HttpRouter.HttpRouter)
        .asHttpEffect()
        .pipe(HttpEffect.toWebHandlerWith(context))
      yield* pluginsLoaded(context, tmp.path)

      const credentials = Context.get(context, Credential.Service)
      yield* credentials.create({
        integrationID: Integration.ID.make("openai"),
        value: Credential.OAuth.make({
          type: "oauth",
          methodID: Integration.MethodID.make("chatgpt-browser"),
          access: "old-access",
          refresh: "old-refresh",
          expires: 1,
        }),
      })

      const url = new URL("/api/experimental/provider/balances", "http://openrho.local")
      url.searchParams.set("location[directory]", tmp.path)
      const response = yield* Effect.promise(() =>
        handler(new Request(url, { headers: { authorization: `Basic ${btoa("opencode:secret")}` } })),
      )
      expect(response.status).toBe(200)
      expect(requests.filter((item) => item.includes("auth.openai.com"))).toEqual([])
    } finally {
      globalThis.fetch = realFetch
    }
  }),
  60_000,
)
