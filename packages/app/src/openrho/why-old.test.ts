import { expect, test } from "bun:test"
import { chatWhy } from "./why"
// A chat that ended more than 24 h ago: its messages are not loaded, the engine's list is all there is.
const old = (outcome: "succeeded" | "failed", listed: any) =>
  chatWhy({ now: 1_000_000, offline: false, status: "ready", messages: [], jobs: [], outcome, listed })
test("a question from the day before yesterday still needs him", () =>
  expect(old("succeeded", { name: "needs-you", reason: "question" }).state).toBe("needs-you"))
test("a sign-in that failed the day before yesterday still says so", () =>
  expect(old("failed", { name: "needs-you", reason: "sign-in" }).reason).toBe("sign-in"))
test("no credit stays no credit", () =>
  expect(old("failed", { name: "broke-off", reason: "credit" }).reason).toBe("credit"))
