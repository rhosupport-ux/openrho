import { describe, expect, it } from "bun:test"
import { ForYou } from "../src/for-you.js"
import { SessionState } from "../src/session-state.js"

const NOW = 1_000_000
const facts = (more: Partial<SessionState.Facts>) => SessionState.of({ now: NOW, running: false, ...more })

describe("why a chat is quiet (line 112)", () => {
  it("is needs-you only when it really asks", () => {
    expect(facts({ ask: "permission", running: true })).toEqual({ name: "needs-you", reason: "permission" })
    expect(facts({ outcome: "succeeded", last: "Shall I send it?" })).toEqual({ name: "needs-you", reason: "question" })
    expect(facts({ outcome: "failed", error: { type: "provider.auth", message: "no key" } })).toEqual({
      name: "needs-you",
      reason: "sign-in",
    })
  })

  it("says a chat was cut off when the engine stopped under it", () => {
    expect(facts({ outcome: "failed", error: { type: SessionState.CUT_OFF, message: "cut off" } })).toEqual({
      name: "broke-off",
      reason: "cut-off",
    })
  })

  it("needs you while its card on For You waits for an answer, but not while it works or after it broke off", () => {
    expect(facts({ outcome: "succeeded", card: true })).toEqual({ name: "needs-you", reason: "question" })
    expect(facts({ outcome: "succeeded", card: true, nextRun: NOW + 60 })).toEqual({
      name: "needs-you",
      reason: "question",
    })
    expect(facts({ running: true, card: true })).toEqual({ name: "works" })
    expect(facts({ outcome: "interrupted", card: true })).toEqual({ name: "broke-off", reason: "stopped" })
  })

  it("counts only a card that asks, on the chat it names", () => {
    const card = { id: "call_1", sessionID: "ses_1", time: 1, title: "Which photo?", asks: true }
    expect(ForYou.waits({ forYou: card }, "ses_1")).toBe(true)
    expect(ForYou.waits({ forYou: { ...card, asks: false } }, "ses_1")).toBe(false)
    expect(ForYou.waits({ forYou: card }, "ses_fork")).toBe(false)
    expect(ForYou.waits({ forYou: "broken" }, "ses_1")).toBe(false)
    expect(ForYou.waits(undefined, "ses_1")).toBe(false)
  })

  it("works while a turn or a background job runs, and sleeps for what the engine knows", () => {
    expect(facts({ running: true })).toEqual({ name: "works" })
    expect(facts({ jobs: ["shell"], outcome: "succeeded" })).toEqual({ name: "works" })
    expect(facts({ jobs: ["subagent"], outcome: "succeeded" })).toEqual({ name: "sleeps", reason: "agent" })
    expect(facts({ running: true, retry: { type: "provider.rate-limit", at: NOW + 5 } })).toEqual({
      name: "sleeps",
      reason: "limit",
      until: NOW + 5,
    })
    expect(facts({ outcome: "succeeded", nextRun: NOW + 60 })).toEqual({ name: "sleeps", reason: "timer", until: NOW + 60 })
  })

  it("says why a turn broke off", () => {
    const failed = (type: string, message: string, more: object = {}) =>
      facts({ outcome: "failed", error: { type, message, ...more }, failedAt: NOW - 10 })
    expect(failed("unknown", "boom")).toEqual({ name: "broke-off", reason: "error" })
    expect(failed("provider.invalid-request", "Your RHOBEAR balance has run out.")).toEqual({
      name: "broke-off",
      reason: "credit",
    })
    expect(failed("provider.rate-limit", "slow down", { retryAfterMs: 100 })).toEqual({
      name: "broke-off",
      reason: "limit",
      until: NOW + 90,
    })
    expect(facts({ outcome: "failed" })).toEqual({ name: "broke-off", reason: "error" })
    expect(facts({ outcome: "interrupted" })).toEqual({ name: "broke-off", reason: "stopped" })
  })

  it("is done when the turn ended by itself, and says nothing when it knows nothing", () => {
    expect(facts({ outcome: "succeeded", last: "All sent." })).toEqual({ name: "done" })
    expect(facts({})).toBeUndefined()
  })

  it("takes the question and the failure from the newest messages only", () => {
    const answer = (text: string) => ({ type: "assistant", content: [{ type: "text", text }] })
    expect(SessionState.fromMessages([answer("Which one?")]).last).toBe("Which one?")
    expect(SessionState.fromMessages([answer("Which one?"), { type: "user" }]).last).toBeUndefined()
    const error = { type: "provider.auth", message: "no" }
    expect(SessionState.fromMessages([answer("x"), { type: "idle", error, time: { created: 7 } }])).toMatchObject({
      error,
      failedAt: 7,
    })
  })

  it("does not say Done for a turn that never ended, or was cut by the app closing", () => {
    const said = (messages: Parameters<typeof SessionState.fromMessages>[0]) =>
      facts({ outcome: "succeeded", ...SessionState.fromMessages(messages) })
    const ended = { type: "idle", outcome: "succeeded" as const }
    const waiting = { type: "assistant", content: [{ type: "tool", state: { status: "running" } }] }
    expect(said([{ type: "user" }, waiting])).toBeUndefined()
    expect(said([ended, { type: "user" }, { type: "assistant", content: [] }])).toBeUndefined()
    // On shutdown the engine writes the end of the turn but leaves the chat's own outcome as it was.
    expect(said([{ type: "user" }, waiting, { type: "idle", outcome: "interrupted" }])).toBeUndefined()
    expect(said([{ type: "user" }, { type: "assistant", content: [] }, ended])).toEqual({ name: "done" })
  })
})
