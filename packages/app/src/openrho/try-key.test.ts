import { expect, test } from "bun:test"
import type { ServerApi } from "@/runtime/server/api"
import { tryKey } from "./try-key"

const waits = { catalog: 20, answer: 1000, slow: 1000 }

/** A server with a key store and one provider, whose model answers the way the test says. */
function server(input: { answer: () => Promise<unknown>; reason?: "credit" | "key"; models?: number }) {
  const saved: { id: string; key: string; label?: string }[] = []
  const used: string[] = []
  let count = 0

  const api = {
    integration: {
      get: async () => ({ data: { connections: saved.map((row) => ({ type: "credential", id: row.id })) } }),
      connect: { key: async (row: { key: string }) => void saved.push({ id: `crd_${++count}`, key: row.key }) },
    },
    credential: {
      update: async (row: { credentialID: string; label?: string }) =>
        void Object.assign(saved.find((item) => item.id === row.credentialID)!, { label: row.label }),
      activate: async (row: { credentialID: string }) => void used.push(row.credentialID),
      remove: async (row: { credentialID: string }) =>
        void saved.splice(
          saved.findIndex((item) => item.id === row.credentialID),
          1,
        ),
    },
    provider: { list: async () => ({ data: [{ id: "acme" }] }) },
    model: {
      list: async () => ({
        data: Array.from({ length: input.models ?? 1 }, (_, index) => ({
          id: `m${index}`,
          providerID: "acme",
          enabled: true,
          status: "active",
          capabilities: { output: ["text"] },
          cost: [],
          time: { released: 1 },
        })),
      }),
    },
    experimental: {
      generate: { text: input.answer },
      provider: { refused: async () => (input.reason ? [{ providerID: "acme", reason: input.reason }] : []) },
    },
  }

  // SAFETY: only what tryKey calls.
  return { api: api as unknown as ServerApi, keys: () => saved.map((row) => row.key), saved, used }
}

const no = () => Promise.reject(new Error("no"))

const run = (api: ServerApi, key: string, kept?: readonly string[]) =>
  tryKey(api, { integrationID: "acme", key, kept }, waits)

test("a key works once a model has answered with it", async () => {
  const { api, keys } = server({ answer: async () => "OK" })
  expect(await run(api, "good")).toMatchObject({ ok: true, models: 1, model: { id: "m0" } })
  expect(keys()).toEqual(["good"])
})

test("a key the provider rejects is not kept, and an older one is left alone", async () => {
  const { api, keys } = server({ answer: no, reason: "key" })
  await api.integration.connect.key({ integrationID: "acme", key: "older" })
  expect(await run(api, "bad")).toEqual({ ok: false, reason: "rejected", kept: [] })
  expect(keys()).toEqual(["older"])
})

test("no answer, no credit and no models each say so, and the key stays", async () => {
  const silent = server({ answer: no })
  expect(await run(silent.api, "a")).toMatchObject({ ok: false, reason: "silent", kept: ["crd_1"] })
  expect(silent.keys()).toEqual(["a"])
  expect(await run(server({ answer: no, reason: "credit" }).api, "a")).toMatchObject({ ok: false, reason: "credit" })
  expect(await run(server({ answer: no, models: 0 }).api, "a")).toMatchObject({ ok: false, reason: "no-models" })
})

test("trying again replaces what the last try left", async () => {
  const { api, keys } = server({ answer: no })
  const first = await run(api, "typo")
  await run(api, "right", first.ok ? [] : first.kept)
  expect(keys()).toEqual(["right"])
})

test("a changed key takes the old one's name and place only once it answered", async () => {
  const change = async (input: Parameters<typeof server>[0]) => {
    const made = server(input)
    await made.api.integration.connect.key({ integrationID: "acme", key: "old" })
    const replaces = { id: "crd_1", label: "Work" }
    const tried = await tryKey(made.api, { integrationID: "acme", key: "new", replaces }, waits)

    return { ...made, tried }
  }

  const good = await change({ answer: async () => "OK" })
  expect(good.saved).toEqual([{ id: "crd_2", key: "new", label: "Work" }])

  for (const input of [{ answer: no }, { answer: no, reason: "credit" }, { answer: no, reason: "key" }] as const) {
    const bad = await change(input)
    expect(bad.tried).toMatchObject({ ok: false, kept: [] })
    expect(bad.keys()).toEqual(["old"])
    expect(bad.used).toEqual(["crd_1"])
  }
})
