import { expect, test } from "bun:test"
import { SessionState } from "@openrho/schema/session-state"
import { cutOff } from "./cut-off"

const ended = (type: string) => [
  { type: "idle", outcome: "failed" as const, error: { type, message: "" }, time: { created: 5 } },
]

test("a chat counts as cut off only while it still waits for its person", () => {
  const chat = { status: "failed", outcome: "failed", messages: ended(SessionState.CUT_OFF) } as const

  for (const [more, expected] of [
    [{}, true],
    [{ messages: [], listed: { name: "broke-off", reason: "cut-off" } }, true],
    // What the chat itself says comes before an older list.
    [{ messages: ended("provider.auth"), listed: { name: "broke-off", reason: "cut-off" } }, false],
    [{ messages: [] }, false],
    [{ status: "working" }, false],
    [{ outcome: "succeeded" }, false],
  ] as const)
    expect(cutOff({ ...chat, ...more })).toBe(expected)
})
