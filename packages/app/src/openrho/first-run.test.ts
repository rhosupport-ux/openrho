import { describe, expect, test } from "bun:test"
import { firstRun, signInDialog } from "./first-run"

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
})

describe("signInDialog", () => {
  test("Sign in with RHOBEAR opens the connect dialog at RHOBEAR alone, at the default location", () => {
    expect(signInDialog("rhobear", undefined)).toEqual({ provider: "rhobear", standalone: true, defaultLocation: true })
  })
  test("Use another provider opens the full list, in the chat's folder when it has one", () => {
    expect(signInDialog(undefined, "/repo")).toEqual({ provider: undefined, standalone: false, defaultLocation: false })
  })
})
