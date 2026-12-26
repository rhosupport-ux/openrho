import { expect, test } from "bun:test"
import { Provider } from "@openrho/schema/provider"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { accountComputers } from "../src/rho/account"
import {
  computerAddress,
  computerAllowed,
  computerCall,
  computerID,
  computerMakers,
  computerPath,
} from "../src/rho/computers"
import type { CredentialVault } from "../src/rho/credential-vault"
import { cloudBase, type Fetch } from "../src/rho/device"
import { makeRhoPanels } from "../src/rho/panels"
import { remoteRouteAllowed } from "../src/rho/remote-routes"
import { commitCloudCredential, readCloudSession } from "../src/rho/session"

const SELF = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"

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

async function signedIn(send?: Fetch) {
  const home = await mkdtemp(join(tmpdir(), "rho-computers-test-"))
  const store = vault()
  await commitCloudCredential(
    {
      url: "https://cloud.example.test",
      email: "a@example.test",
      token: "synthetic-session",
      signedInAt: "2026-12-24T00:00:00.000Z",
    },
    store,
    home,
  )
  return { home, store, panels: makeRhoPanels({ home, vault: store, ...(send ? { send } : {}) }) }
}

test("the computer list keeps what it can show and drops a row it cannot use", async () => {
  const send: Fetch = async () =>
    Response.json({
      machines: [
        {
          id: SELF,
          name: "Studio PC",
          os: "linux",
          version: "2.6.0",
          lastSeenAt: "2026-12-24T10:00:00.000Z",
          online: true,
        },
        { id: OTHER, name: 42, online: false },
        { id: "33333333-3333-4333-8333-333333333333", name: "Away", online: true, away: "yes", os: 5 },
        { id: "44444444-4444-4444-8444-444444444444", name: "Unknown", online: "yes" },
        { id: 5, name: "No id", online: true },
        { name: "No id at all", online: true },
      ],
    })
  expect(await accountComputers("https://cloud.example.test", "synthetic-session", send)).toEqual([
    {
      id: SELF,
      name: "Studio PC",
      os: "linux",
      version: "2.6.0",
      lastSeenAt: "2026-12-24T10:00:00.000Z",
      online: true,
    },
    { id: OTHER, name: "Computer", online: false },
    { id: "33333333-3333-4333-8333-333333333333", name: "Away", online: true },
  ])
})

test("a computer that is away keeps the cloud's reason, and only a reason the app knows", async () => {
  const send: Fetch = async () =>
    Response.json({
      machines: ["closed", "switched_off", "lost", null, "asleep"].map((away) => ({ id: OTHER, online: false, away })),
    })

  expect(
    (await accountComputers("https://cloud.example.test", "synthetic-session", send)).map((item) => item.away),
  ).toEqual(["closed", "switched_off", "lost", undefined, undefined])
})

test("the list is read with the account session; a cloud that does not answer is an error, never an empty list", async () => {
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    calls.push(`${init?.method} ${String(input)} ${new Headers(init?.headers).get("authorization")}`)
    return Response.json({ machines: [] })
  }
  expect(await accountComputers("https://cloud.example.test", "synthetic-session", send)).toEqual([])
  expect(calls).toEqual(["GET https://cloud.example.test/v1/machines Bearer synthetic-session"])
  await expect(
    accountComputers("https://cloud.example.test", "synthetic-session", async () => {
      throw new Error("no answer")
    }),
  ).rejects.toThrow("no answer")
  await expect(
    accountComputers("https://cloud.example.test", "synthetic-session", async () => new Response("", { status: 503 })),
  ).rejects.toThrow("HTTP 503")
  await expect(
    accountComputers("https://cloud.example.test", "synthetic-session", async () => Response.json({})),
  ).rejects.toThrow("Invalid machines response")
})

test("the account's computers leave this one out, and signed out is null with no cloud call", async () => {
  const send: Fetch = async () =>
    Response.json({
      machines: [
        { id: SELF, name: "This one", online: true },
        { id: OTHER, name: "Studio PC", online: false },
        // The cloud names a computer with a UUID; this row could be listed but never reached.
        { id: "studio", name: "Not a machine", online: true },
      ],
    })
  const { home, panels } = await signedIn(send)
  try {
    const session = readCloudSession(home)!
    await writeFile(
      join(home, "machine.json"),
      JSON.stringify({
        sessionId: session.sessionId,
        url: cloudBase("https://cloud.example.test"),
        id: SELF,
        name: "This one",
      }),
    )
    expect(await panels.computers()).toEqual({ computers: [{ id: OTHER, name: "Studio PC", online: false }] })
  } finally {
    await rm(home, { recursive: true, force: true })
  }

  const other = await mkdtemp(join(tmpdir(), "rho-computers-test-"))
  let called = false
  try {
    const panels = makeRhoPanels({
      home: other,
      vault: vault(),
      send: async () => {
        called = true
        return Response.json({ machines: [] })
      },
    })
    expect(await panels.computers()).toBeNull()
    expect(called).toBe(false)
  } finally {
    await rm(other, { recursive: true, force: true })
  }
})

test("a cloud that does not answer makes the computer list an error, not an empty list", async () => {
  const { home, panels } = await signedIn(async () => {
    throw new Error("The cloud request failed (HTTP 502)")
  })
  try {
    await expect(panels.computers()).rejects.toThrow("HTTP 502")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("the door's address, computer id and path", () => {
  expect(computerID(SELF)).toBe(true)
  expect(computerID("not-a-uuid")).toBe(false)
  expect(computerID("11111111-1111-4111-8111-11111111111z")).toBe(false)
  expect(computerAddress("https://cloud.example.test", SELF, "/api/session?x=1")).toBe(
    `https://cloud.example.test/v1/machines/${SELF}/c/api/session?x=1`,
  )
  expect(computerPath(`http://openrho.local/api/experimental/rhobear/computers/${SELF}/c/api/session?x=1`)).toEqual({
    id: SELF,
    pathname: "/api/session",
    search: "?x=1",
  })
  expect(computerPath(`http://openrho.local/api/experimental/rhobear/computers/${SELF}/c`)).toEqual({
    id: SELF,
    pathname: "",
    search: "",
  })
  expect(computerPath("http://openrho.local/api/experimental/rhobear/computers")).toBeUndefined()
})

test("this computer's password in the address never goes on to the cloud or the other computer", () => {
  const door = `/api/experimental/rhobear/computers/${SELF}/c/api/session`
  expect(computerPath(`${door}?auth_token=c2VjcmV0&x=1`)?.search).toBe("?x=1")
  expect(computerPath(`${door}?x=1&auth%5Ftoken=c2VjcmV0&auth_token=dHdv`)?.search).toBe("?x=1")
  expect(computerPath(`${door}?auth_token=c2VjcmV0`)?.search).toBe("")
})

test("only a listed path on a UUID computer goes through, and this door is not on the relay's list", () => {
  expect(computerAllowed("GET", SELF, "/api/session")).toBe(true)
  expect(computerAllowed("POST", SELF, "/api/session")).toBe(true)
  expect(computerAllowed("GET", SELF, "/api/event")).toBe(true)
  expect(computerAllowed("GET", SELF, "/api/provider")).toBe(false)
  expect(computerAllowed("GET", SELF, "/api/session/../x")).toBe(false)
  expect(computerAllowed("GET", SELF, "/api/session/%2e%2e")).toBe(false)
  expect(computerAllowed("GET", SELF, "/api/session/a%2Fb")).toBe(false)
  expect(computerAllowed("PATCH", SELF, "/api/session")).toBe(false)
  expect(computerAllowed("GET", "not-a-uuid", "/api/session")).toBe(false)
  expect(computerAllowed("GET", SELF, "/api/experimental/rhobear/computers/" + SELF + "/c/api/session")).toBe(false)
  expect(remoteRouteAllowed("GET", `/api/experimental/rhobear/computers/${SELF}/c/api/session`)).toBe(false)
})

test("the window's credentials never go on, and only the named headers come back", async () => {
  let seen: RequestInit | undefined
  const send: Fetch = async (_input, init) => {
    seen = init
    return new Response("ok", {
      headers: {
        "content-type": "text/plain",
        "content-length": "2",
        "set-cookie": "session=secret",
        "x-secret": "no",
      },
    })
  }
  const answer = await computerCall(
    "https://cloud.example.test",
    "synthetic-session",
    {
      id: SELF,
      method: "GET",
      path: "/api/session",
      headers: new Headers({
        authorization: "Basic d2luZG93OnNlY3JldA==",
        cookie: "window=1",
        accept: "application/json",
        "x-request-id": "r-1",
        "x-secret": "no",
      }),
      signal: new AbortController().signal,
    },
    send,
  )
  const sent = new Headers(seen?.headers)
  expect(sent.get("authorization")).toBe("Bearer synthetic-session")
  expect(sent.get("accept")).toBe("application/json")
  expect(sent.get("x-request-id")).toBe("r-1")
  expect(sent.has("cookie")).toBe(false)
  expect(sent.has("x-secret")).toBe(false)
  expect(seen?.redirect).toBe("error")
  expect(answer.headers.get("content-type")).toBe("text/plain")
  expect(answer.headers.get("content-length")).toBe("2")
  expect(answer.headers.has("set-cookie")).toBe(false)
  expect(answer.headers.has("x-secret")).toBe(false)
  expect(await answer.text()).toBe("ok")
})

test("a POST body streams to the cloud", async () => {
  let got = ""
  let method = ""
  const send: Fetch = async (_input, init) => {
    method = init?.method ?? ""
    got = await new Response(init?.body).text()
    return new Response("made", { status: 201 })
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"text":"hi"}'))
      controller.close()
    },
  })
  const answer = await computerCall(
    "https://cloud.example.test",
    "synthetic-session",
    {
      id: SELF,
      method: "POST",
      path: "/api/session",
      headers: new Headers({ "content-type": "application/json" }),
      body,
      signal: new AbortController().signal,
    },
    send,
  )
  expect(method).toBe("POST")
  expect(got).toBe('{"text":"hi"}')
  expect(answer.status).toBe(201)
})

test("an answer arrives before it ends", async () => {
  let push: ((chunk: string) => void) | undefined
  let close: (() => void) | undefined
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (chunk) => controller.enqueue(new TextEncoder().encode(chunk))
      close = () => controller.close()
    },
  })
  const send: Fetch = async () => new Response(stream, { headers: { "content-type": "text/event-stream" } })
  const answer = await computerCall(
    "https://cloud.example.test",
    "synthetic-session",
    {
      id: SELF,
      method: "GET",
      path: "/api/event",
      headers: new Headers(),
      signal: new AbortController().signal,
    },
    send,
  )
  const reader = answer.body!.getReader()
  push!("data: one\n\n")
  expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: one\n\n")
  push!("data: two\n\n")
  expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: two\n\n")
  close!()
  expect((await reader.read()).done).toBe(true)
})

test("a window that goes away aborts the cloud call", async () => {
  const gone = new AbortController()
  let cloudSignal: AbortSignal | undefined
  const send: Fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      cloudSignal = init?.signal ?? undefined
      cloudSignal?.addEventListener("abort", () => reject(new Error("aborted")))
    })
  const call = computerCall(
    "https://cloud.example.test",
    "synthetic-session",
    {
      id: SELF,
      method: "GET",
      path: "/api/event",
      headers: new Headers(),
      signal: gone.signal,
    },
    send,
  )
  gone.abort()
  await expect(call).rejects.toThrow("aborted")
  expect(cloudSignal?.aborted).toBe(true)
})

test("the computer's own refusals are handed on as they come", async () => {
  for (const status of [401, 404, 413, 429, 503, 504]) {
    const answer = await computerCall(
      "https://cloud.example.test",
      "synthetic-session",
      {
        id: SELF,
        method: "GET",
        path: "/api/session",
        headers: new Headers(),
        signal: new AbortController().signal,
      },
      async () => Response.json({ error: `refused-${status}` }, { status }),
    )
    expect(answer.status).toBe(status)
    expect(await answer.json()).toEqual({ error: `refused-${status}` })
  }
})

test("a redirect is refused rather than followed", async () => {
  const cloud = Bun.serve({
    port: 0,
    fetch: () => new Response("", { status: 302, headers: { location: "https://elsewhere.example.test/" } }),
  })
  try {
    await expect(
      computerCall("http://127.0.0.1:" + cloud.port, "synthetic-session", {
        id: SELF,
        method: "GET",
        path: "/api/session",
        headers: new Headers(),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow()
  } finally {
    cloud.stop(true)
  }
})

test("the makers are one row per provider, RHOBEAR for the computer's own, and no invented setting", () => {
  const makers = computerMakers(
    {
      location: { directory: "/home/studio" },
      data: [
        { id: "m1", providerID: "rhobear" },
        { id: "m2", providerID: "anthropic" },
        { id: "m3", providerID: "anthropic" },
        { id: "m4", providerID: "unknown-provider" },
        { id: "m5" },
        { id: "m6", providerID: 7 },
      ],
    },
    (id) => (id === "anthropic" ? "Anthropic" : undefined),
  )
  expect(makers).toEqual({
    location: { directory: "/home/studio" },
    data: [
      { id: Provider.ID.make("rhobear"), name: "RHOBEAR", activation: "auto", package: "" },
      { id: Provider.ID.make("anthropic"), name: "Anthropic", activation: "auto", package: "" },
      { id: Provider.ID.make("unknown-provider"), name: "unknown-provider", activation: "auto", package: "" },
    ],
  })
  expect(JSON.stringify(makers)).not.toContain("baseURL")
  expect(JSON.stringify(makers)).not.toContain("apiKey")
  expect(() => computerMakers({ data: [] }, () => undefined)).toThrow("Invalid models answer")
  expect(() => computerMakers({ location: { directory: "/x" } }, () => undefined)).toThrow("Invalid models answer")
})
