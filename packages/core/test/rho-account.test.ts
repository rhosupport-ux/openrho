import type { Fetch } from "../src/rho/device"
import { expect, test } from "bun:test"
import { accountServers, createInferenceKey, inferenceCatalog, inferenceCredit, inferenceKeys, mcpUsage } from "../src/rho/account"

test("account requests use the configured cloud and do not follow redirects", async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const send: Fetch = async (input, init) => {
    requests.push({ url: String(input), init })
    return Response.json({ id: "key-id", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
  }
  expect(await createInferenceKey("https://cloud.example.test", "synthetic-session", "rho", send)).toEqual({
    id: "key-id", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1",
  })
  expect(requests[0].url).toBe("https://cloud.example.test/v1/inference/keys")
  expect(requests[0].init?.redirect).toBe("error")
  expect(new Headers(requests[0].init?.headers).get("authorization")).toBe("Bearer synthetic-session")
})

test("credit reads reject errors rather than reporting a fabricated balance", async () => {
  const send: Fetch = async () => new Response("", { status: 401 })
  await expect(inferenceCredit("https://cloud.example.test", "synthetic-session", send)).rejects.toThrow("401")
})

test("reads the real balance shape and rejects invalid amounts", async () => {
  expect(await inferenceCredit("https://cloud.example.test", "synthetic-session", async () => Response.json({ balanceUsd: 12.5 }))).toBe(12.5)
  await expect(inferenceCredit("https://cloud.example.test", "synthetic-session", async () => Response.json({ balanceUsd: -1 }))).rejects.toThrow()
})

test("rejects unsafe inference endpoints returned by the cloud", async () => {
  const send: Fetch = async () => Response.json({ id: "key-id", token: "synthetic-inference-key", baseUrl: "http://remote.example.test/v1" })
  await expect(createInferenceKey("https://cloud.example.test", "synthetic-session", "rho", send)).rejects.toThrow()
})

test("never sends account credentials to an insecure nonlocal server", async () => {
  let called = false
  const send: Fetch = async () => { called = true; return Response.json({}) }
  await expect(inferenceCredit("http://cloud.example.test", "synthetic-session", send)).rejects.toThrow()
  expect(called).toBe(false)
})

test("ends only the current device session on its issuing cloud", async () => {
  const { endDeviceSession } = await import("../src/rho/account")
  const calls: { url: string; method: string | undefined; auth: string | null }[] = []
  const fetcher: Fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method, auth: new Headers(init?.headers).get("authorization") })
    return calls.length === 1
      ? Response.json({ devices: [{ id: "someone-else" }, { id: "this/device", current: true }] })
      : Response.json({ ok: true })
  }
  expect(await endDeviceSession("https://example.test", "synthetic-session", fetcher)).toBe(true)
  expect(calls.map((call) => [call.url, call.method])).toEqual([
    ["https://example.test/v1/auth/devices", "GET"],
    ["https://example.test/v1/auth/devices/this%2Fdevice", "DELETE"],
  ])
  expect(calls.every((call) => call.auth === "Bearer synthetic-session")).toBe(true)
})

test("does not report session cleanup when the cloud cannot confirm it", async () => {
  const { endDeviceSession } = await import("../src/rho/account")
  expect(await endDeviceSession("https://example.test", "synthetic", async () => Response.json({ devices: [] }))).toBe(false)
  expect(await endDeviceSession("https://example.test", "synthetic", async () => { throw new TypeError("offline") })).toBe(false)
  expect(await endDeviceSession("https://example.test", "synthetic", async () => new Response(null, { status: 401 }))).toBe(true)
})

test("revokes an inference key with its account session and encodes its id", async () => {
  const { revokeInferenceKey } = await import("../src/rho/account")
  const calls: { url: string; method: string | undefined; auth: string | null }[] = []
  const fetcher: Fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method, auth: new Headers(init?.headers).get("authorization") })
    return Response.json({ ok: true })
  }
  expect(await revokeInferenceKey("https://example.test", "synthetic-session", "key/id", fetcher)).toBe(true)
  expect(calls).toEqual([{ url: "https://example.test/v1/inference/keys/key%2Fid", method: "DELETE", auth: "Bearer synthetic-session" }])
})

test("keeps inference cleanup pending when the cloud cannot confirm revocation", async () => {
  const { revokeInferenceKey } = await import("../src/rho/account")
  expect(await revokeInferenceKey("https://example.test", "synthetic", "id", async () => new Response(null, { status: 503 }))).toBe(false)
  expect(await revokeInferenceKey("https://example.test", "synthetic", "id", async () => new Response(null, { status: 404 }))).toBe(true)
})

test("names and retail prices come from the account's API catalog; unusable values are skipped", async () => {
  const requests: string[] = []
  const send: Fetch = async (input) => {
    requests.push(String(input))
    return Response.json({
      models: [
        { id: "deepseek-ai/DeepSeek-V4.1-Flash", name: "DeepSeek V4.1 Flash", inputPerM: 0.24, outputPerM: 0.72 },
        { id: "zai-org/GLM-5.3", name: "", inputPerM: 1.08, outputPerM: -1 },
        { id: "bad\u0000id", name: "Bad", inputPerM: 1, outputPerM: 1 },
      ],
    })
  }
  expect(await inferenceCatalog("https://cloud.example.test", "synthetic-session", send)).toEqual(
    new Map([
      ["deepseek-ai/DeepSeek-V4.1-Flash", { name: "DeepSeek V4.1 Flash", price: { input: 0.24, output: 0.72 } }],
      ["zai-org/GLM-5.3", {}],
    ]),
  )
  expect(requests).toEqual(["https://cloud.example.test/v1/inference/models"])
})

test("a model list without its models array is refused, not read as an empty catalog", async () => {
  for (const body of [{ data: [] }, { error: "unauthorized" }, { models: "none" }]) {
    await expect(inferenceCatalog("https://cloud.example.test", "synthetic-session", async () => Response.json(body))).rejects.toThrow(
      "Invalid model list response",
    )
  }
})

test("lists the account's API keys without any secret and skips malformed rows", async () => {
  const requests: string[] = []
  const send: Fetch = async (input) => {
    requests.push(String(input))
    return Response.json({ keys: [
      { id: "a".repeat(64), label: "Studio PC", createdAt: "2026-12-08T10:00:00.000Z", lastUsedAt: "2026-12-11T09:58:00.000Z", token: "must-not-pass" },
      { id: "b".repeat(64), label: "", createdAt: "2026-12-10T10:00:00.000Z", lastUsedAt: null },
      { label: "no id" },
    ] })
  }
  const keys = await inferenceKeys("https://cloud.example.test", "synthetic-session", send)
  expect(requests).toEqual(["https://cloud.example.test/v1/inference/keys"])
  // A row with no id can't be shown or revoked, so the list says it is not the account's whole list.
  expect(keys).toEqual({ complete: false, keys: [
    { id: "a".repeat(64), label: "Studio PC", createdAt: "2026-12-08T10:00:00.000Z", lastUsedAt: "2026-12-11T09:58:00.000Z" },
    { id: "b".repeat(64), label: "", createdAt: "2026-12-10T10:00:00.000Z" },
  ] })
  await expect(inferenceKeys("https://cloud.example.test", "synthetic-session", async () => Response.json({}))).rejects.toThrow()
})

// The cloud keeps a key's name as it was typed, control characters included. A key is the account's whatever its name,
// so the list keeps every key with an id, cleaning only what it shows; leaving one out would read as revoked.
test("keeps a key whose name or date can't be shown, with a clean name, and is then the whole list", async () => {
  const send: Fetch = async () => Response.json({ keys: [
    { id: "k-tab", label: "Studio\tPC\u0007", createdAt: "2026-12-08T10:00:00.000Z" },
    { id: "k-date", label: "Laptop", createdAt: "bad\ndate" },
  ] })
  expect(await inferenceKeys("https://cloud.example.test", "synthetic-session", send)).toEqual({ complete: true, keys: [
    { id: "k-tab", label: "Studio PC", createdAt: "2026-12-08T10:00:00.000Z" },
    { id: "k-date", label: "Laptop", createdAt: "" },
  ] })
})

test("reads the MCP pack, its period and each tool's calls; no pack is not zero calls", async () => {
  const usage = await mcpUsage("https://cloud.example.test", "synthetic-session", async () => Response.json({
    subscription: null,
    period: { start: "2026-12-09T00:00:00.000Z", end: "2027-01-09T00:00:00.000Z" },
    pack: { id: "mcp-starter", label: "MCP Starter", calls: 1000, used: 412, left: 588, renews: true },
    tools: [
      { tool: "imagine.generate", bucket: "credits", calls: 9, lastAt: "2026-12-11T00:00:00.000Z" },
      { tool: "search.web", bucket: "pack", calls: 4 },
      // The cloud's own dev tools, and any bucket it adds later, are not the customer's plan or credit.
      { tool: "dev.reset", bucket: "internal", calls: 2 },
      { tool: "new.thing", bucket: "credit", calls: 1 },
      { tool: 7 },
    ],
    plan: "OpenRho Pro",
  }))
  expect(usage).toEqual({
    pack: { label: "MCP Starter", calls: 1000, used: 412, left: 588, renews: true },
    periodEnd: "2027-01-09T00:00:00.000Z",
    tools: [{ tool: "imagine.generate", bucket: "credits", calls: 9 }, { tool: "search.web", bucket: "pack", calls: 4 }],
  })
  const none = await mcpUsage("https://cloud.example.test", "synthetic-session", async () => Response.json({ pack: null, period: { month: "2026-12" }, tools: [] }))
  expect(none).toEqual({ tools: [] })
})

test("lists the account's rented servers, not its API wallet or deleted ones", async () => {
  const requests: string[] = []
  const servers = await accountServers("https://cloud.example.test", "synthetic-session", async (input) => {
    requests.push(String(input))
    return Response.json({ spaces: [
      { spaceId: "sp-1", tier: "shell", status: "ready", provider: "hetzner", serverId: "123", createdAt: "2026-12-01T00:00:00.000Z" },
      { spaceId: "api:00000000-0000-0000-0000-000000000000", tier: "api", status: "active", provider: null },
      { spaceId: "sp-2", tier: "shell", status: "deleted", provider: "hetzner" },
      { spaceId: "sp-3", tier: "space", status: "provisioning", provider: "hetzner", createdAt: "2026-12-11T00:00:00.000Z" },
    ] })
  })
  expect(requests).toEqual(["https://cloud.example.test/v1/spaces"])
  expect(servers).toEqual([
    { id: "sp-1", tier: "shell", status: "ready", createdAt: "2026-12-01T00:00:00.000Z" },
    { id: "sp-3", tier: "space", status: "provisioning", createdAt: "2026-12-11T00:00:00.000Z" },
  ])
})
