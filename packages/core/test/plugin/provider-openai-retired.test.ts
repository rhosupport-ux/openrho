import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { OpenAIPlugin } from "@openrho/core/plugin/provider/openai"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

const addPlugin = Effect.fn(function* () {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* OpenAIPlugin.effect(host)
})
const saved = (expires: number, label?: string) =>
  Effect.flatMap(Credential.Service, (all) =>
    all.create({
      integrationID: Integration.ID.make("openai"),
      label,
      value: Credential.OAuth.make({
        type: "oauth",
        methodID: Integration.MethodID.make("chatgpt-browser"),
        access: "old-access",
        refresh: "old-refresh",
        expires,
        metadata: { accountID: "acct_1", email: "ann@example.com" },
      }),
    }),
  )
const answering = (answer: () => Response) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const real = globalThis.fetch
      const asked: { url: string; body: string }[] = []
      globalThis.fetch = (async (url: any, init: any) => {
        asked.push({ url: String(url), body: String(init?.body) })
        return answer()
      }) as never
      return { asked, real }
    }),
    ({ real }) => Effect.sync(() => void (globalThis.fetch = real)),
  )
const openai = Integration.ID.make("openai")

describe("an old Codex sign-in", () => {
  it.effect("is still renewed with the only client ID its token works with", () =>
    Effect.gen(function* () {
      const { asked } = yield* answering(() =>
        Response.json({ access_token: "new-access", refresh_token: "new-refresh", id_token: "x", expires_in: 3600 }),
      )
      const row = yield* saved(1)
      yield* addPlugin()
      const integrations = yield* Integration.Service
      const active = yield* integrations.connection.active(openai)
      const value = yield* integrations.connection.resolve(active!)
      expect(value).toMatchObject({
        type: "oauth",
        methodID: "chatgpt-browser",
        access: "new-access",
        metadata: { accountID: "acct_1" },
      })
      expect(asked).toHaveLength(1)
      expect(asked[0]!.body).toContain("client_id=app_EMoamEEZ73f0CkXaXp7hrann")
      expect((yield* (yield* Credential.Service).get(row.id))?.value).toMatchObject({ refresh: "new-refresh" })
    }),
  )
  it.effect("marks only itself: a key saved later is active and carries no mark", () =>
    Effect.gen(function* () {
      yield* saved(Date.now() + 3_600_000)
      yield* (yield* Credential.Service).create({
        integrationID: openai,
        value: Credential.Key.make({ type: "key", key: "synthetic" }),
      })
      yield* addPlugin()
      const list = (yield* (yield* Integration.Service).get(openai))!.connections as any[]
      expect(list.map((item) => [item.method, item.experimental?.retired])).toEqual([
        ["key", undefined],
        ["oauth", true],
      ])
    }),
  )
  it.effect("cannot be started, and nothing goes out", () =>
    Effect.gen(function* () {
      const { asked } = yield* answering(() => Response.json({}))
      yield* addPlugin()
      const integrations = yield* Integration.Service
      for (const id of ["chatgpt-browser", "chatgpt-headless"]) {
        const refused: any = yield* integrations.oauth
          .connect({ integrationID: openai, methodID: Integration.MethodID.make(id) })
          .pipe(Effect.flip)
        expect(String(refused.cause)).toContain("Sign in the new way")
      }
      expect(asked).toEqual([])
    }),
  )
  it.effect("whose renewal is refused says that it needs a new sign-in", () =>
    Effect.gen(function* () {
      yield* answering(() => Response.json({ error: "invalid_grant" }, { status: 400 }))
      yield* saved(1)
      yield* addPlugin()
      const integrations = yield* Integration.Service
      const failed: any = yield* integrations.connection
        .resolve((yield* integrations.connection.active(openai))!)
        .pipe(Effect.flip)
      // What the app reads: the integration as listed.
      const after = (yield* integrations.get(openai))!.connections[0]
      expect(String(failed.cause ?? failed)).toContain("sign-in has ended")
      expect(after).toMatchObject({ status: { status: "needs_auth" } })
    }),
  )
})
