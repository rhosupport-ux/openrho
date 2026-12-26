import type { Fetch } from "../src/rho/device"
import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { VaultUnavailable, type CredentialVault } from "../src/rho/credential-vault"
import { provisionInferenceKey } from "../src/rho/inference"
import { makeRhoPanels } from "../src/rho/panels"
import { commitCloudCredential, forgetCloudCredential, readCloudSession } from "../src/rho/session"

function vault(): CredentialVault {
  const values = new Map<string, string>()
  return {
    available: async () => null,
    get: async (id) => values.get(id) ?? null,
    probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => {
      values.set(id, value)
    },
    delete: async (id) => {
      values.delete(id)
    },
  }
}

// Signs the current account out, as `rho logout` does, so another can sign in.
async function signOut(store: CredentialVault, home: string) {
  await forgetCloudCredential(readCloudSession(home)?.sessionId ?? null, store, home)
}

async function signedIn(send: Fetch) {
  const home = await mkdtemp(join(tmpdir(), "rho-panels-test-"))
  const store = vault()
  await commitCloudCredential(
    {
      url: "https://cloud.example.test",
      email: "a@example.test",
      token: "synthetic-session",
      signedInAt: "2026-12-11T00:00:00.000Z",
    },
    store,
    home,
  )
  return { home, store, panels: makeRhoPanels({ home, vault: store, send }) }
}

test("every read is null while signed out, and no cloud call is made", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-panels-test-"))
  let called = false
  const panels = makeRhoPanels({
    home,
    vault: vault(),
    send: async () => {
      called = true
      return Response.json({})
    },
  })
  try {
    expect(await panels.keys()).toBeNull()
    expect(await panels.credit()).toBeNull()
    expect(await panels.mcp()).toBeNull()
    expect(await panels.servers()).toBeNull()
    expect(await panels.serverOrder()).toBeNull()
    expect(await panels.createKey("Studio PC")).toBeNull()
    expect(await panels.revokeKey("k-1")).toBeNull()
    expect(called).toBe(false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("the account row names who is signed in even while the credential store does not answer", async () => {
  const { home, store, panels } = await signedIn(async () => new Response("", { status: 500 }))
  try {
    expect(await panels.account()).toEqual({ email: "a@example.test" })
    store.get = async () => {
      throw new VaultUnavailable("powershell.exe did not answer")
    }
    expect(await panels.account()).toEqual({ email: "a@example.test" })
    store.get = () => new Promise(() => {})
    expect(await panels.account()).toEqual({ email: "a@example.test" })
    // A secret that is confirmed gone is a sign-in that has to be made again.
    store.get = async () => null
    expect(await panels.account()).toBeNull()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("answers carry the account's data but never the session, and mark the app's own key", async () => {
  const send: Fetch = async (input, init) => {
    const url = String(input)
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST")
      return Response.json({ id: "k-app", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/inference/keys"))
      return Response.json({
        keys: [
          { id: "k-app", label: "rho", createdAt: "2026-12-11T00:00:00.000Z" },
          {
            id: "k-2",
            label: "Studio PC",
            createdAt: "2026-12-08T00:00:00.000Z",
            lastUsedAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      })
    if (url.endsWith("/v1/inference/credit")) return Response.json({ balanceUsd: 18.42 })
    return new Response("", { status: 404 })
  }
  const { home, store, panels } = await signedIn(send)
  try {
    const session = readCloudSession(home)!
    await provisionInferenceKey({ ...session, token: "synthetic-session" }, store, home, send)
    const keys = await panels.keys()
    expect(keys).toEqual({
      account: expect.any(String),
      complete: true,
      keys: [
        { id: "k-app", label: "rho", createdAt: "2026-12-11T00:00:00.000Z", app: true },
        {
          id: "k-2",
          label: "Studio PC",
          createdAt: "2026-12-08T00:00:00.000Z",
          lastUsedAt: "2026-12-11T00:00:00.000Z",
          app: false,
        },
      ],
    })
    expect(await panels.credit()).toEqual({ balanceUsd: 18.42 })
    expect(JSON.stringify([keys, await panels.credit()])).not.toContain("synthetic-session")
    await expect(panels.revokeKey("k-app")).rejects.toThrow("own key")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a new key is returned once with its base URL; revoking another key goes to the cloud", async () => {
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${String(input)}`)
    if (init?.method === "POST")
      return Response.json({ id: "k-3", token: "synthetic-new-key", baseUrl: "https://proxy.example.test/v1" })
    return Response.json({})
  }
  const { home, panels } = await signedIn(send)
  try {
    expect(await panels.createKey("  Automations ")).toEqual({
      id: "k-3",
      token: "synthetic-new-key",
      baseUrl: "https://proxy.example.test/v1",
      account: expect.any(String),
    })
    expect(await panels.revokeKey("k-2")).toEqual({ revoked: true })
    expect(calls).toEqual([
      "POST https://cloud.example.test/v1/inference/keys",
      "DELETE https://cloud.example.test/v1/inference/keys/k-2",
    ])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

// A key's cleanup is bound to the account that made it: another account's list, or its 404, proves nothing about it.
test("a new key and the key list name their account; a revoke bound to another account never reaches the cloud", async () => {
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${String(input)}`)
    if (init?.method === "POST")
      return Response.json({ id: "k-3", token: "synthetic-new-key", baseUrl: "https://proxy.example.test/v1" })
    if (init?.method === "DELETE") return new Response("", { status: 404 })
    return Response.json({ keys: [] })
  }
  const { home, store, panels } = await signedIn(send)
  try {
    const created = await panels.createKey("Slow laptop")
    const list = await panels.keys()
    expect(created?.account).toBeString()
    expect(list?.account).toBe(created!.account)
    expect(JSON.stringify([created, list])).not.toContain("synthetic-session")

    await signOut(store, home)
    await commitCloudCredential(
      {
        url: "https://cloud.example.test",
        email: "b@example.test",
        token: "synthetic-session-b",
        signedInAt: "2026-12-12T00:00:00.000Z",
      },
      store,
      home,
    )
    calls.length = 0
    expect((await panels.keys())?.account).not.toBe(created!.account)
    expect(await panels.revokeKey("k-3", created!.account)).toEqual({ revoked: false, otherAccount: true })
    expect(calls).toEqual(["GET https://cloud.example.test/v1/inference/keys"])

    // Back on the account that made it, the same revoke goes through (a 404 there does mean the key is gone).
    await signOut(store, home)
    await commitCloudCredential(
      {
        url: "https://cloud.example.test",
        email: "a@example.test",
        token: "synthetic-session-a2",
        signedInAt: "2026-12-12T01:00:00.000Z",
      },
      store,
      home,
    )
    expect(await panels.revokeKey("k-3", created!.account)).toEqual({ revoked: true })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a press on the Tools page is never paid by an account other than the one it was made as", async () => {
  const calls: string[] = []
  const { home, panels } = await signedIn(async (input) => {
    calls.push(String(input))
    return Response.json({ result: { structuredContent: { text: "Done" } } })
  })
  const press = { tool: "web.search" as const, operation: "press-0001", input: { query: "bears" } }
  try {
    expect(await panels.useTool({ ...press, email: "b@example.test" })).toMatchObject({
      ok: false,
      code: "other_account",
    })
    expect(calls).toEqual([])
    expect(await panels.useTool({ ...press, email: "a@example.test" })).toEqual({ ok: true, result: { text: "Done" } })
    expect(calls).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("an unreadable record of the app's key refuses every revoke, but the list still loads", async () => {
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${String(input)}`)
    return Response.json({ keys: [{ id: "k-1", label: "rho", createdAt: "2026-12-11T00:00:00.000Z" }] })
  }
  const { home, panels } = await signedIn(send)
  try {
    await writeFile(join(home, "inference.json"), "{ not json")
    expect(await panels.keys()).toEqual({
      account: expect.any(String),
      complete: true,
      keys: [{ id: "k-1", label: "rho", createdAt: "2026-12-11T00:00:00.000Z", app: false }],
    })
    await expect(panels.revokeKey("k-1")).rejects.toThrow("can't tell which key this app uses")
    expect(calls.filter((call) => call.startsWith("DELETE"))).toEqual([])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("signed in, the MCP and servers panels read the account through its session", async () => {
  const send: Fetch = async (input, init) => {
    const url = String(input)
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer synthetic-session")
    if (url.endsWith("/v1/mcp/usage"))
      return Response.json({
        period: { end: "2027-01-09T00:00:00.000Z" },
        pack: { label: "MCP Starter", calls: 1000, used: 412, left: 588, renews: true },
        tools: [{ tool: "search.web", bucket: "pack", calls: 4 }],
      })
    if (url.endsWith("/v1/spaces"))
      return Response.json({
        spaces: [{ spaceId: "sp-1", tier: "shell", status: "ready", createdAt: "2026-12-01T00:00:00.000Z" }],
      })
    return new Response("", { status: 404 })
  }
  const { home, panels } = await signedIn(send)
  try {
    expect(await panels.mcp()).toEqual({
      pack: { label: "MCP Starter", calls: 1000, used: 412, left: 588, renews: true },
      periodEnd: "2027-01-09T00:00:00.000Z",
      tools: [{ tool: "search.web", bucket: "pack", calls: 4 }],
    })
    expect(await panels.servers()).toEqual({
      servers: [{ id: "sp-1", tier: "shell", status: "ready", createdAt: "2026-12-01T00:00:00.000Z" }],
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("remote control: shows this computer and whether the relay has it online, never its token", async () => {
  const calls: string[] = []
  const { home, store, panels } = await signedIn(async (url, init) => {
    calls.push(`${init?.method ?? "GET"} ${url}`)
    if (String(url).endsWith("/v1/machines") && init?.method === "POST")
      return Response.json(
        { machine: { id: "m-1", name: "Studio PC" }, token: "rho_mch_synthetic-connector-token" },
        { status: 201 },
      )
    if (String(url).endsWith("/v1/machines/m-1") && (init?.method ?? "GET") === "GET")
      return Response.json({ machine: { id: "m-1", name: "Studio PC", online: true } })
    if (String(url).endsWith("/v1/machines/m-1") && init?.method === "DELETE") return Response.json({ ok: true })
    throw new Error(`unexpected ${url}`)
  })
  try {
    expect(await panels.remote()).toEqual({ enabled: false, removed: false, ask: "first", machine: null, online: null })
    const session = readCloudSession(home)!
    const { registerMachine } = await import("../src/rho/machine")
    const fresh = makeRhoPanels({
      home,
      vault: store,
      send: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`)
        if (String(url).endsWith("/v1/machines") && init?.method === "POST")
          return Response.json(
            { machine: { id: "m-1", name: "Studio PC" }, token: "rho_mch_synthetic-connector-token" },
            { status: 201 },
          )
        if ((init?.method ?? "GET") === "GET")
          return Response.json({ machine: { id: "m-1", name: "Studio PC", online: true } })
        return Response.json({ ok: true })
      },
    })
    await registerMachine(
      { ...session, token: "synthetic-session" },
      store,
      home,
      { name: "Studio PC", os: "linux", harnesses: ["openrho"] },
      async () =>
        Response.json(
          { machine: { id: "m-1", name: "Studio PC" }, token: "rho_mch_synthetic-connector-token" },
          { status: 201 },
        ),
    )
    const shown = await fresh.remote()
    expect(shown).toEqual({
      enabled: true,
      removed: false,
      ask: "tell",
      machine: { id: "m-1", name: "Studio PC" },
      online: true,
    })
    expect(JSON.stringify(shown)).not.toContain("rho_mch_")
    expect(await fresh.setRemote(false)).toMatchObject({ enabled: false })
    expect(await fresh.setRemote(true)).toMatchObject({ enabled: true })
    expect(await fresh.removeComputer()).toEqual({ removed: true })
    expect(await fresh.remote()).toEqual({ enabled: false, removed: false, machine: null, online: null })
    expect(calls).toContain("DELETE https://cloud.example.test/v1/machines/m-1")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("remote control reads null while signed out", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-panels-test-"))
  try {
    const panels = makeRhoPanels({
      home,
      vault: vault(),
      send: async () => {
        throw new Error("no call")
      },
    })
    expect(await panels.remote()).toBeNull()
    expect(await panels.setRemote(false)).toBeNull()
    expect(await panels.removeComputer()).toBeNull()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("guest answers stay on the device until a signed-in user chooses to transfer them", async () => {
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    expect(String(input)).toBe("https://cloud.example.test/v1/account/profile")
    calls.push(init?.method ?? "GET")
    if (init?.method !== "PUT") return Response.json({ profile: null })
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer synthetic-session")
    expect(JSON.parse(String(init.body))).toEqual({ app: "openrho", revision: null, role: "student" })
    return Response.json({
      profile: {
        role: "student",
        role_other: null,
        view_mode: null,
        answers: {},
        asked_by_app: "openrho",
        answered_at: "",
        revision: "server-revision",
      },
    })
  }
  const { home, store, panels } = await signedIn(send)
  try {
    await signOut(store, home)
    const guest = await panels.setProfile(null, null, { role: "student" })
    expect(guest.profile?.role).toBe("student")
    expect(calls).toEqual([])

    await commitCloudCredential(
      {
        url: "https://cloud.example.test",
        email: "a@example.test",
        token: "synthetic-session",
        signedInAt: "",
      },
      store,
      home,
    )
    const current = await panels.profile()
    if (!current) throw new Error("expected the account profile state")
    expect(typeof current.account).toBe("string")
    expect(current.profile).toBeNull()
    expect(current.device?.role).toBe("student")
    await expect(panels.setProfile(null, null, { role: "student" })).rejects.toThrow("account changed")
    expect(calls).toEqual(["GET"])

    const saved = await panels.setProfile(current.account, null, { role: "student", role_other: null })
    expect(saved.profile?.role).toBe("student")
    await panels.discardDeviceProfile(guest.profile!.revision)
    expect(await panels.profile()).toMatchObject({ device: null })
    expect(calls).toEqual(["GET", "PUT", "GET"])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("an expired session asks for a sign-in, as no session does", async () => {
  const { home, panels } = await signedIn(async () => Response.json({ error: "unauthorized" }, { status: 401 }))
  try {
    await writeFile(join(home, "bill.html"), "<title>Bill</title>")
    expect(await panels.pages()).toBeNull()
    expect(await panels.sharePage(join(home, "bill.html"), home)).toBeNull()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("an older account service leaves About you unavailable until the route is present", async () => {
  let response = () => Response.json({ error: "not_found" }, { status: 404 })
  const { home, panels } = await signedIn(async () => response())
  try {
    expect(await panels.profile()).toBeNull()
    response = () => Response.json({ profile: null })
    expect(await panels.profile()).toMatchObject({ account: expect.any(String), profile: null })
    // Only the account API's own not_found answer means the route is missing; a proxy or other 404 stays an error.
    response = () => new Response("<html>not found</html>", { status: 404 })
    await expect(panels.profile()).rejects.toThrow("404")
    response = () => Response.json({ error: "other" }, { status: 404 })
    await expect(panels.profile()).rejects.toThrow("404")
    response = () => Response.json({ error: "unauthorized" }, { status: 401 })
    await expect(panels.profile()).rejects.toThrow("401")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a thumb goes with the account's session; a note only as the text that was given, and nothing while signed out", async () => {
  const sent: { url: string; auth: string | null; body: unknown }[] = []
  const { home, store, panels } = await signedIn(async (input, init) => {
    sent.push({
      url: String(input),
      auth: new Headers(init?.headers).get("authorization"),
      body: JSON.parse(String(init?.body)),
    })
    return Response.json({})
  })
  const to = { url: "https://cloud.example.test/v1/models/feedback", auth: "Bearer synthetic-session" }
  try {
    expect(await panels.feedback({ model: "ours", thumb: "down" })).toEqual({ sent: true })
    expect(await panels.feedback({ model: "ours", thumb: null })).toEqual({ sent: true })
    expect(await panels.feedback({ model: "ours", text: "It was ten" })).toEqual({ sent: true })
    expect(sent).toEqual([
      { ...to, body: { model: "ours", thumb: "down" } },
      { ...to, body: { model: "ours", thumb: null } },
      { ...to, body: { model: "ours", kind: "feedback", text: "It was ten" } },
    ])
    await signOut(store, home)
    expect(await panels.feedback({ model: "ours", thumb: "up" })).toBeNull()
    expect(sent).toHaveLength(3)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
