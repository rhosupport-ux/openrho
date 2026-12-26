import { expect, test } from "bun:test"
import type { ConfigEntry, IntegrationInfo } from "@openrho/client/promise"
import { addedModels, providerPlace, providersOff } from "./place"

type Told = Extract<ConfigEntry, { readonly type: "document" }>["info"]

const file = (path: string, info: Told, writable?: true): ConfigEntry => ({ type: "document", path, info, writable })

const integration = (connections: IntegrationInfo["connections"]): IntegrationInfo => ({
  id: "modal",
  name: "Modal",
  methods: [],
  connections,
})

const key = { type: "credential", id: "crd_1", label: "Work", method: "key" } as const

const env = { type: "env", name: "MODAL_KEY" } as const

const entry = { providers: { modal: { name: "My Modal" } } }

const deny = { action: "provider.use", resource: "modal", effect: "deny" } as const

test("a provider is where its connection comes from: a key, then an entry, then the environment", () => {
  const own = file("/me/openrho.jsonc", entry, true)
  expect(providerPlace("modal", integration([key, env]), [own])).toEqual({ type: "account" })
  expect(providerPlace("modal", integration([env]), [own])).toEqual({ type: "entry", path: "/me/openrho.jsonc" })
  expect(providerPlace("modal", integration([env]), [])).toEqual({ type: "env", name: "MODAL_KEY" })
  expect(providerPlace("modal", undefined, [])).toEqual({ type: "found" })
})

test("an entry a project repeats is the project's", () => {
  const entries = [file("/me/openrho.jsonc", entry, true), file("/shop/openrho.json", entry)]
  expect(providerPlace("modal", undefined, entries)).toEqual({ type: "file", path: "/shop/openrho.json" })
})

test("only what the person turned off here counts as off, and it keeps its name", () => {
  const own = file("/me/openrho.jsonc", { ...entry, policies: [deny] }, true)
  expect(providersOff([own])).toEqual([{ id: "modal", name: "My Modal" }])
  expect(providerPlace("modal", integration([key]), [own])).toEqual({ type: "off" })
  expect(providersOff([file("/shop/openrho.json", { policies: [deny] })])).toEqual([])
  expect(providersOff([file("/me/a.jsonc", { policies: [deny, { ...deny, effect: "allow" }] }, true)])).toEqual([])
  expect(providersOff([file("/me/a.jsonc", { policies: [{ ...deny, resource: "*" }] }, true)])).toEqual([])
})

test("a model's name alone says nothing of where a provider comes from, and can be taken out again", () => {
  const named = file("/me/openrho.jsonc", { providers: { modal: { models: { "maker/new:free": {} } } } }, true)
  expect(providerPlace("modal", integration([env]), [named])).toEqual({ type: "env", name: "MODAL_KEY" })
  expect(providerPlace("modal", integration([]), [named])).toEqual({ type: "found" })
  expect(addedModels("modal", [named])).toEqual(["maker/new:free"])
  // A model the file says more about was written by hand: it is the file's, and so is the provider.
  const told = file("/me/openrho.jsonc", { providers: { modal: { models: { chat: { name: "Chat" } } } } }, true)
  expect(providerPlace("modal", integration([env]), [told])).toEqual({ type: "entry", path: "/me/openrho.jsonc" })
  expect(addedModels("modal", [told])).toEqual([])
  expect(addedModels("modal", [file("/shop/openrho.json", { providers: { modal: { models: { x: {} } } } })])).toEqual(
    [],
  )
})
