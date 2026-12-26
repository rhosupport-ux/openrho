import { describe, expect, test } from "bun:test"
import { SessionState } from "@openrho/schema/session-state"
import { dict as en } from "@/runtime/i18n/en"
import { chatWhy, unused, whyShort, whyWords } from "./why"

const NOW = 1_000_000
const chat = (more: Partial<Parameters<typeof chatWhy>[0]>) =>
  chatWhy({ now: NOW, offline: false, status: "ready", messages: [], jobs: [], ...more })
const said = (text: string) => ({ type: "assistant", content: [{ type: "text", text }] })

describe("the state a chat shows (line 112)", () => {
  test("open requests and running turns come from what is live", () => {
    expect(chat({ status: "approval" })).toEqual({ state: "needs-you", reason: "permission" })
    expect(chat({ status: "input" })).toEqual({ state: "needs-you", reason: "question" })
    expect(chat({ status: "working" })).toEqual({ state: "works" })
    expect(chat({ status: "working", offline: true })).toEqual({ state: "unknown" })
  })

  test("a card on For You that waits for an answer comes before how the turn ended", () => {
    const waiting = { state: "needs-you", reason: "question" } as const
    expect(chat({ outcome: "succeeded", card: true })).toEqual(waiting)
    expect(chat({ outcome: "succeeded", card: true, listed: { name: "done" }, pull: "open" })).toEqual(waiting)
    expect(chat({ status: "working", card: true })).toEqual({ state: "works" })
  })

  test("a pull request shows once the turn is over, after an open question", () => {
    expect(chat({ outcome: "succeeded", pull: "open" })).toEqual({ state: "pr-open" })
    expect(chat({ outcome: "succeeded", pull: "merged" })).toEqual({ state: "merged" })
    expect(chat({ outcome: "succeeded", pull: "closed" })).toEqual({ state: "done" })
    expect(chat({ outcome: "succeeded", pull: "open", messages: [said("Merge it?")] })).toEqual({
      state: "needs-you",
      reason: "question",
    })
    expect(chat({ status: "working", pull: "open" })).toEqual({ state: "works" })
  })

  test("falls back to what the list said, and else does not know", () => {
    expect(chat({ listed: { name: "broke-off", reason: "credit" } })).toEqual({ state: "broke-off", reason: "credit" })
    expect(chat({})).toEqual({ state: "unknown" })
  })

  test("says it in one or two words, with the time where there is one", () => {
    const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${values.when}` : key)
    const clock = () => "14:00"
    expect(whyWords({ state: "sleeps", reason: "limit", until: 5 }, t, clock)).toBe(
      "openrho.why.sleeps.limit.until 14:00",
    )
    expect(whyWords({ state: "sleeps", reason: "agent" }, t, clock)).toBe("openrho.why.sleeps.agent")
    expect(whyWords({ state: "broke-off", reason: "credit" }, t, clock)).toBe("openrho.why.broke-off.credit")
    expect(whyWords({ state: "needs-you", reason: "question" }, t, clock)).toBe("openrho.why.needs-you")
    expect(whyWords({ state: "unknown" }, t, clock)).toBe("openrho.why.unknown")
    expect(whyShort({ state: "sleeps", reason: "timer", until: 5 }, t, clock)).toBe("openrho.why.until 14:00")
    expect(whyShort({ state: "sleeps", reason: "agent" }, t, clock)).toBe("openrho.why.short.sleeps.agent")
  })

  test("in a row every state has words, short enough to stand whole beside the name", () => {
    const t = (key: string) => (en as Record<string, string>)[key] ?? `missing ${key}`
    const all = SessionState.Name.literals.flatMap((state) =>
      [undefined, ...SessionState.Reason.literals].map((reason) => whyShort({ state, reason }, t, () => "")),
    )
    const words = [
      ...all,
      ...(["pr-open", "merged", "unknown"] as const).map((state) => whyShort({ state }, t, () => "")),
    ]
    expect(words.filter((word) => word.startsWith("missing") || word.length > 14)).toEqual([])
  })
})

test("a chat nobody used yet has nothing to say, while one that ran keeps its state", () => {
  expect(unused(chat({}), { time: {} })).toBe(true)
  expect(unused(chat({}), { time: { idle: 5 } })).toBe(false)
  expect(unused(chat({}), { time: { busy: 5 } })).toBe(false)
  expect(unused(chat({}), { outcome: "interrupted", time: {} })).toBe(false)
  expect(unused({ state: "done" }, { time: {} })).toBe(false)
})
