import { expect } from "bun:test"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { Panels } from "../src/handlers/rhobear"
import { createRoutes } from "../src/routes"
import { pluginsLoaded } from "./fixture/routes"

const account = "a".repeat(32)

/** A server with a Groq key, and an OpenAI key that is for a gateway of the person's own. */
const serve = Effect.fnUntraced(function* (password?: string) {
  const tmp = yield* tmpdirScoped("openrho-one-key-")
  const sent: string[][] = []
  const panels = {
    oneKey: async () => ({
      account,
      email: "a@example.test",
      readable: true,
      fee: { freeCallsPerMonth: 10_000, perThousandCallsUsd: 0.5 },
      providers: [
        { id: "groq", name: "Groq", host: "api.groq.com", joined: false },
        { id: "openai", name: "OpenAI", host: "api.openai.com", joined: true, tail: "1111" },
        { id: "openrouter", name: "OpenRouter", host: "openrouter.ai", joined: false },
      ],
    }),
    joinOneKey: async (...input: string[]) => {
      sent.push(input)
      return { result: "in" }
    },
    leaveOneKey: async (...input: string[]) => {
      sent.push(input)
      return { out: true }
    },
  } as unknown as Context.Service.Shape<typeof Panels>
  const context = yield* Layer.build(
    createRoutes({
      ...(password ? { password } : {}),
      database: { path: ":memory:" },
      models: { fetch: false },
      fs: { filewatcher: false },
      config: {
        directory: tmp.path,
        project: false,
        content: JSON.stringify({ providers: { openai: { settings: { baseURL: "http://127.0.0.1:9/v1" } } } }),
      },
    }).pipe(Layer.provide(HttpServer.layerServices), Layer.provide(Layer.succeed(Panels, panels))),
  )
  const handler = Context.get(context, HttpRouter.HttpRouter).asHttpEffect().pipe(HttpEffect.toWebHandlerWith(context))
  const request = (method: string, route: string, body?: unknown) =>
    Effect.promise(async (signal) => {
      const url = new URL(route, "http://openrho.local")
      url.searchParams.set("location[directory]", tmp.path)
      const response = await handler(
        new Request(url, {
          method,
          headers: {
            ...(password ? { authorization: `Basic ${btoa(`opencode:${password}`)}` } : {}),
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal,
        }),
      )
      return { status: response.status, text: await response.text() }
    })
  yield* pluginsLoaded(context, tmp.path)
  for (const [integrationID, key] of [
    ["groq", "gsk-made-up-key"],
    ["openai", "sk-for-my-gateway"],
  ])
    yield* request("POST", "/api/credential", { integrationID, value: { type: "key", key } })

  return { request, sent }
})

const list = "/api/experimental/provider/one-key"

it.live(
  "a key goes out for its own provider only, and no answer carries it",
  () =>
    Effect.gen(function* () {
      const { request, sent } = yield* serve("secret")
      const all = yield* request("GET", list)
      expect(JSON.parse(all.text)).toMatchObject({ account, email: "a@example.test" })
      expect(JSON.parse(all.text).providers).toEqual([
        { id: "groq", name: "Groq", joined: false, here: "yes" },
        { id: "openai", name: "OpenAI", joined: true, tail: "1111", here: "own address" },
        { id: "openrouter", name: "OpenRouter", joined: false, here: "no" },
      ])
      expect(sent).toEqual([])

      const join = (id: string, who = account) =>
        Effect.map(request("POST", `${list}/${id}`, { account: who }), (answer) => JSON.parse(answer.text))
      expect(yield* join("openai")).toEqual({ result: "no key" })
      expect(yield* join("openrouter")).toEqual({ result: "no key" })
      expect(yield* join("mistral")).toEqual({ result: "no key" })
      expect(yield* join("groq", "b".repeat(32))).toEqual({ result: "other account" })
      expect(sent).toEqual([])
      expect(yield* join("groq")).toEqual({ result: "in" })
      expect(sent).toEqual([[account, "groq", "gsk-made-up-key"]])
      expect(all.text).not.toContain("made-up")

      expect(JSON.parse((yield* request("DELETE", `${list}/openai?account=${account}`)).text)).toEqual({ out: true })
      expect(sent.at(-1)).toEqual([account, "openai"])
    }),
  60_000,
)

it.live(
  "a server without a password sends nothing and tells nothing",
  () =>
    Effect.gen(function* () {
      const { request, sent } = yield* serve()
      expect((yield* request("GET", list)).status).toBe(403)
      expect((yield* request("POST", `${list}/groq`, { account })).status).toBe(403)
      expect((yield* request("DELETE", `${list}/openai?account=${account}`)).status).toBe(403)
      expect(sent).toEqual([])
    }),
  60_000,
)
