import { describe, expect, test } from "bun:test"
import type { IntegrationInfo } from "@openrho/client/promise"
import { firstRun, modelConnections, signInDialog } from "./first-run"

describe("firstRun", () => {
  // A fresh OpenRho install has no model and nothing to chat with until it signs in; the new chat screen asks for the
  // RHOBEAR sign-in instead of showing a composer that cannot send.
  test.each([
    { anyConnection: undefined, expected: "wait" },
    { anyConnection: false, expected: "sign-in" },
    { anyConnection: true, expected: "chat" },
  ] as const)("anyConnection $anyConnection -> $expected", ({ anyConnection, expected }) => {
    expect(firstRun(anyConnection)).toBe(expected)
  })

  test("Just look around shows the real sample without inventing a model connection", () => {
    expect(firstRun(false, true)).toBe("look")
    expect(firstRun(true, true)).toBe("look")
    expect(firstRun(undefined, true)).toBe("look")
    expect(firstRun(false, false)).toBe("sign-in")
  })
})

describe("modelConnections", () => {
  const row = (id: string, connected: boolean, source?: string) =>
    // SAFETY: the rule reads only these fields of an integration.
    ({ id, name: id, connections: connected ? [{}] : [], metadata: source ? { source } : undefined }) as IntegrationInfo

  test("a connected app is not a model to chat with", () => {
    expect(modelConnections([row("gmail", true, "mcp"), row("anthropic", false)])).toEqual([])
  })
  test("a provider's own connection is", () => {
    const found = modelConnections([row("gmail", true, "mcp"), row("anthropic", true)])
    expect(found.map((item) => item.id)).toEqual(["anthropic"])
  })
})

test("a provider nobody is signed in to, and a search key, are not model connections", () => {
  const signedOut = { type: "credential", status: { status: "needs_auth", message: "Not logged in" } }

  const rows = [
    { id: "claude-agent", connections: [signedOut] },
    { id: "exa", connections: [{ type: "credential" }], metadata: { source: "websearch" } },
    { id: "openai", connections: [signedOut, { type: "credential" }] },
  ]

  // SAFETY: the rule reads only these fields of an integration.
  expect(modelConnections(rows as IntegrationInfo[]).map((row) => row.id)).toEqual(["openai"])
})

describe("signInDialog", () => {
  test("Sign in with RHOBEAR opens the connect dialog at RHOBEAR alone, at the default location", () => {
    expect(signInDialog("rhobear", undefined)).toEqual({ provider: "rhobear", standalone: true, defaultLocation: true })
  })
  test("Use another provider opens the full list, in the chat's folder when it has one", () => {
    expect(signInDialog(undefined, "/repo")).toEqual({ provider: undefined, standalone: false, defaultLocation: false })
  })
})
