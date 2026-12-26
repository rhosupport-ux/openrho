import { expect, test } from "bun:test"
import { VaultUnavailable } from "../src/rho/credential-vault"
import { modelsArrived, modelsFailed, modelsRefused } from "../src/rho/models-read"

test("a refused read counts until the models are here, for that sign-in alone", () => {
  expect(modelsFailed("one")).toBe(false)
  modelsRefused("one", new Error("HTTP 409"))
  expect(modelsFailed("one")).toBe(true)
  expect(modelsFailed("two")).toBe(false)
  modelsArrived("two")
  expect(modelsFailed("one")).toBe(true)
  modelsArrived("one")
  expect(modelsFailed("one")).toBe(false)
})

test("a slow computer's credential store is still on its way, not a failure", () => {
  modelsRefused("slow", new VaultUnavailable("powershell.exe did not answer"))
  expect(modelsFailed("slow")).toBe(false)
})

test("a late failure of an old sign-in does not hide the failure of the one signed in now", () => {
  modelsRefused("now", new Error("HTTP 409"))
  modelsRefused("old", new Error("HTTP 401"))
  expect(modelsFailed("now")).toBe(true)
  modelsArrived("old")
  expect(modelsFailed("now")).toBe(true)
})
