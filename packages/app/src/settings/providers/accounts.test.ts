import { expect, test } from "bun:test"
import type { IntegrationInfo } from "@openrho/client/promise"
import { activeProviderAccount, identityAccount, providerAccounts, runsOnKey } from "./accounts"

const integration = (connections: IntegrationInfo["connections"]): IntegrationInfo => ({
  id: "openai",
  name: "OpenAI",
  methods: [],
  connections,
})

test("provider accounts keep the server's active-first credential order and ignore environment keys", () => {
  const value = integration([
    { type: "credential", id: "cred_work", label: "Work", method: "key" },
    { type: "env", name: "OPENAI_API_KEY" },
    { type: "credential", id: "cred_personal", label: "Personal", method: "oauth" },
  ])

  expect(providerAccounts(value)).toEqual([
    { type: "credential", id: "cred_work", label: "Work", method: "key" },
    { type: "credential", id: "cred_personal", label: "Personal", method: "oauth" },
  ])
  expect(activeProviderAccount(value)).toEqual({ type: "credential", id: "cred_work", label: "Work", method: "key" })

  const env = integration([{ type: "env", name: "OPENAI_API_KEY" }])
  expect(providerAccounts(env)).toEqual([])
  expect(activeProviderAccount(env)).toBeUndefined()
  expect(providerAccounts(undefined)).toEqual([])
})

test("finds the identity's sign-in among the accounts, which settings offer no other account or rename for", () => {
  const acme = {
    type: "credential" as const,
    id: "cred_acme",
    label: "alice@acme.test · Acme SSO",
    method: "oauth" as const,
    experimental: { identity: "Acme SSO" },
  }

  expect(identityAccount(providerAccounts(integration([acme])))).toEqual(acme)
  expect(
    identityAccount(
      providerAccounts(integration([{ type: "credential", id: "cred_work", label: "Work", method: "key" }])),
    ),
  ).toBeUndefined()
})

test("runs on a key: a pasted one or one in the environment, never one that a sign-in stands before", () => {
  const env = { type: "env" as const, name: "OPENAI_API_KEY" }
  const pasted = { type: "credential" as const, id: "cred_work", label: "Work", method: "key" as const }
  const signedIn = { type: "credential" as const, id: "cred_personal", label: "Personal", method: "oauth" as const }

  // Nothing here asks about a settings entry or whether the provider is off: neither takes the key away.
  expect(runsOnKey(integration([env]))).toBe(true)
  expect(runsOnKey(integration([pasted, signedIn]))).toBe(true)
  expect(runsOnKey(integration([signedIn, env]))).toBe(false)
  expect(runsOnKey(integration([]))).toBe(false)
  expect(runsOnKey(undefined)).toBe(false)
})
