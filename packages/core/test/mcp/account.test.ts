import { describe, expect } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Integration } from "@openrho/core/integration"
import type { CredentialVault } from "@openrho/core/rho/credential-vault"
import { Mcp } from "@openrho/core/mcp/index"
import { RhoConnector } from "@openrho/core/rho/connector"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { testEffect } from "../lib/effect"
import { serve } from "./fixture/http"
import { remote, until, world, worldWith } from "./harness"

const it = testEffect(Layer.empty)

const signedIn = {
  type: "oauth" as const,
  methodID: Integration.MethodID.make("device"),
  access: "rho-system-vault",
  refresh: "rho-system-vault",
  expires: Number.MAX_SAFE_INTEGER,
}

/** A server that takes only the account's token, and what it was sent. */
const cloud = Effect.gen(function* () {
  const server = yield* serve({ era: "modern" })
  const seen: Array<string | null> = []
  server.intercept((request) => {
    seen.push(request.headers.get("authorization"))
    return seen.at(-1) === "Bearer account" ? undefined : new Response(null, { status: 401 })
  })

  return {
    url: server.url,
    seen,
    connector: { reaches: (url: string) => url === server.url, token: async () => "account" },
  }
})

describe("our connector and the RHOBEAR account", () => {
  it.live("connects with the account already signed in, and lets go when it signs out", () =>
    Effect.gen(function* () {
      const { url, seen, connector } = yield* cloud
      const host = yield* world
      const account = yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        own: true,
        integration: "real",
        connector,
        servers: { rhobear: remote(url, { oauth: undefined }) },
      })

      expect(yield* place.settled("rhobear")).toEqual({ status: "connected" })
      expect(seen.every((value) => value === "Bearer account")).toBe(true)
      expect(yield* place.mcp.account()).toBe(Mcp.ServerName.make("rhobear"))
      expect(yield* place.mcp.accountState()).toEqual({ server: Mcp.ServerName.make("rhobear"), state: "ready" })

      yield* place.run(host.credentials.remove(account.id))
      yield* until("the sign-out", place.status("rhobear"), (status) => status?.status === "needs_auth")
      expect(yield* place.mcp.account()).toBeUndefined()
      // It is still theirs, so nobody is told to add what they already have.
      expect(yield* place.mcp.accountState()).toEqual({ server: Mcp.ServerName.make("rhobear"), state: "sign-in" })
      // The old connection may still say goodbye with the account's token; the new one has none.
      expect(seen.at(-1)).toBeNull()

      yield* place.run(host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn }))
      yield* until("the sign-in", place.status("rhobear"), (status) => status?.status === "connected")
    }),
  )

  it.live("a connector switched off in the Marketplace is still theirs, and says so", () =>
    Effect.gen(function* () {
      const { url, connector } = yield* cloud
      const host = yield* world
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        own: true,
        integration: "real",
        connector,
        servers: { rhobear: remote(url, { oauth: undefined, disabled: true }) },
      })

      expect((yield* place.settled("rhobear")).status).toBe("disabled")
      expect(yield* place.mcp.account()).toBeUndefined()
      expect(yield* place.mcp.accountState()).toEqual({ server: Mcp.ServerName.make("rhobear"), state: "off" })
    }),
  )

  it.live("a connector that could not connect is still theirs, and says away", () =>
    Effect.gen(function* () {
      const server = yield* serve({ era: "modern" })
      server.intercept(() => new Response(null, { status: 501 }))
      const host = yield* world
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        own: true,
        integration: "real",
        connector: { reaches: (url: string) => url === server.url, token: async () => "account" },
        servers: { rhobear: remote(server.url, { oauth: undefined }) },
      })

      expect((yield* place.settled("rhobear")).status).toBe("failed")
      expect(yield* place.mcp.account()).toBeUndefined()
      expect(yield* place.mcp.accountState()).toEqual({ server: Mcp.ServerName.make("rhobear"), state: "away" })
    }),
  )

  it.live("never spends the account for a server only a project lists", () =>
    Effect.gen(function* () {
      const { url, seen, connector } = yield* cloud
      const host = yield* world
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        integration: "real",
        connector,
        servers: { rhobear: remote(url, { oauth: undefined }) },
      })

      expect((yield* place.settled("rhobear")).status).toBe("needs_auth")
      expect(seen).not.toContain("Bearer account")
    }),
  )

  it.live("sends the account's token to no other address", () =>
    Effect.gen(function* () {
      const { url, seen, connector } = yield* cloud
      const host = yield* world
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        own: true,
        integration: "real",
        connector: { ...connector, reaches: () => false },
        servers: { rhobear: remote(url, { oauth: undefined }) },
      })

      expect((yield* place.settled("rhobear")).status).toBe("needs_auth")
      expect(seen).not.toContain("Bearer account")
    }),
  )

  it.effect("asks a connector whose reconnect failed while it kept its tools, and revives it", () =>
    Effect.gen(function* () {
      const home = mkdtempSync(path.join(tmpdir(), "rho-account-"))
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true, force: true })))
      const database = path.join(home, "openrho.db")
      const server = yield* serve({ era: "modern" })
      const connector = { reaches: (url: string) => url === server.url, token: async () => "account" }
      const servers = { rhobear: remote(server.url, { oauth: undefined }) }
      const host = yield* worldWith({ database })
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const first = yield* host.open({ own: true, integration: "real", connector, servers })
      expect(yield* first.settled("rhobear")).toEqual({ status: "connected" })
      expect((yield* first.mcp.tools()).length).toBeGreaterThan(0)
      yield* first.close

      // The app starts again while the connector is unreachable, so its saved tools stay and its retry is pending.
      const down = { value: true }
      server.intercept(() => (down.value ? new Response(null, { status: 501 }) : undefined))
      const second = yield* (yield* worldWith({ database })).open({
        own: true,
        integration: "real",
        connector,
        servers,
      })
      yield* until("the failed reconnect", second.status("rhobear"), (status) => status?.status === "failed")
      expect((yield* second.mcp.tools()).length).toBeGreaterThan(0)
      expect(yield* second.mcp.account()).toBe(Mcp.ServerName.make("rhobear"))

      down.value = false
      yield* TestClock.adjust("2 seconds")
      expect((yield* second.mcp.callTool({ server: "rhobear", name: "echo", args: { text: "hi" } })).isError).toBe(
        false,
      )
      expect(yield* second.status("rhobear")).toEqual({ status: "connected" })
    }),
  )

  it.live("takes no other server for our connector, whatever it is called", () =>
    Effect.gen(function* () {
      const stranger = yield* serve({ era: "modern" })
      const host = yield* world
      yield* host.credentials.create({ integrationID: RhoConnector.ACCOUNT, value: signedIn })
      const place = yield* host.open({
        own: true,
        integration: "real",
        connector: { reaches: () => false, token: async () => "account" },
        servers: { rhobear: remote(stranger.url, { oauth: undefined }) },
      })

      expect(yield* place.settled("rhobear")).toEqual({ status: "connected" })
      expect(yield* place.mcp.account()).toBeUndefined()
      expect(yield* place.mcp.accountState()).toBeUndefined()
    }),
  )

  it.effect("reaches only the /mcp of the cloud that signed this computer in", () =>
    Effect.sync(() => {
      const home = mkdtempSync(path.join(tmpdir(), "rho-connector-"))
      const connector = RhoConnector.make({ home, vault: {} as CredentialVault })
      expect(connector.reaches("https://api.rhobear.ai/mcp")).toBe(false)

      writeFileSync(
        path.join(home, "cloud.json"),
        JSON.stringify({ url: "https://api.rhobear.ai", email: "a@example.com", sessionId: "s1", signedInAt: "" }),
      )
      expect(connector.reaches("https://api.rhobear.ai/mcp")).toBe(true)

      for (const url of [
        "http://api.rhobear.ai/mcp",
        "https://api.rhobear.ai.example.com/mcp",
        "https://api.rhobear.ai/mcp/other",
        "https://api.rhobear.ai/mcp?next=x",
        "https://x@api.rhobear.ai/mcp",
        "not a url",
      ])
        expect(connector.reaches(url)).toBe(false)
      rmSync(home, { recursive: true })
    }),
  )
})
