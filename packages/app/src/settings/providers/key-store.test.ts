import { expect, test } from "bun:test"
import { dict } from "@/runtime/i18n/en"
import { keyStoreText } from "./key-store"

// SAFETY: keyStoreText asks only for plain keys of the English words, which is all this stand-in answers.
const t = ((key: keyof typeof dict) => dict[key]) as Parameters<typeof keyStoreText>[1]

test("Settings says the keys are encrypted only when the server says so", () => {
  expect(keyStoreText({ store: "system" }, t)).toContain("encrypted with the key store")
  expect(keyStoreText(undefined, t)).toBeUndefined()
})

test("Settings says plainly that keys are readable where there is no key store", () => {
  for (const reason of ["missing-tool", "no-bus", "locked", "other", "off"] as const) {
    const text = keyStoreText({ store: "plain", reason }, t)
    expect(text).toContain("saved readable")
    expect(text?.includes("libsecret")).toBe(reason === "missing-tool")
  }
})

test("sealed keys behind a shut store are never called readable", () => {
  for (const reason of ["missing-tool", "no-bus", "locked", "other"] as const) {
    const text = keyStoreText({ store: "system", reason }, t)
    expect(text).toContain("encrypted, but")
    expect(text).not.toContain("readable")
  }
})

test("a locked or silent key store is not called a missing one", () => {
  expect(keyStoreText({ store: "plain", reason: "locked" }, t)).toContain("is locked")
  expect(keyStoreText({ store: "plain", reason: "other" }, t)).not.toContain("has no key store")
  expect(keyStoreText({ store: "plain", reason: "off" }, t)).toContain("started without a key store")
})
