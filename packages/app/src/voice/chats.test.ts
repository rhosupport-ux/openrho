import { expect, test } from "bun:test"
import { INITIAL_CHATS_STATE, TITLE, spokenTitle, transitionChats, type ChatsEvent, type ChatsState } from "./chats"

function run(events: readonly ChatsEvent[]) {
  const lines: string[] = []
  let state: ChatsState = INITIAL_CHATS_STATE

  for (const event of events) {
    const next = transitionChats(state, event)
    state = next.state
    next.effects.forEach((effect) =>
      lines.push(
        effect.line.type === "one"
          ? `${effect.line.kind}:${effect.line.title}`
          : `${effect.line.kind}:${effect.line.count}`,
      ),
    )
  }

  return { lines, state }
}

const news = (id: string, sessionID: string, title: string, kind: "done" | "waiting" = "done") =>
  ({ type: "news", id, kind, sessionID, title }) as const

test("a chat that finished is said by name", () => {
  expect(run([news("e1", "ses_a", "Fix the parser"), { type: "quiet" }]).lines).toEqual(["done:Fix the parser"])
})

test("a chat waiting for the person says so", () => {
  expect(run([news("e1", "ses_a", "Fix the parser", "waiting"), { type: "quiet" }]).lines).toEqual([
    "waiting:Fix the parser",
  ])
})

test("several at once are one line", () => {
  expect(
    run([news("e1", "ses_a", "One"), news("e2", "ses_b", "Two"), news("e3", "ses_c", "Three"), { type: "quiet" }])
      .lines,
  ).toEqual(["done:3"])
})

test("a mixed batch says one line and keeps the rest for the next quiet moment", () => {
  const { lines } = run([
    news("e1", "ses_a", "One"),
    news("e2", "ses_b", "Two", "waiting"),
    { type: "quiet" },
    { type: "quiet" },
  ])

  expect(lines).toEqual(["done:One", "waiting:Two"])
})

test("the same run is not said twice", () => {
  expect(run([news("e1", "ses_a", "One"), news("e1", "ses_a", "One"), { type: "quiet" }]).lines).toEqual(["done:One"])
})

test("one chat finishing twice before the quiet moment is one line", () => {
  expect(run([news("e1", "ses_a", "One"), news("e2", "ses_a", "One"), { type: "quiet" }]).lines).toEqual(["done:One"])
})

test("a chat that waited and then finished is not still said as waiting", () => {
  expect(
    run([
      news("e1", "ses_a", "Fix the parser", "waiting"),
      news("e2", "ses_a", "Fix the parser"),
      { type: "quiet" },
      { type: "quiet" },
    ]).lines,
  ).toEqual(["done:Fix the parser"])
})

test("an answered waiting is dropped, and only that chat's", () => {
  expect(
    run([
      news("e1", "ses_a", "One", "waiting"),
      news("e2", "ses_b", "Two", "waiting"),
      { type: "withdraw", sessionID: "ses_a" },
      { type: "quiet" },
    ]).lines,
  ).toEqual(["waiting:Two"])
})

test("a chat without a title is counted", () => {
  expect(run([news("e1", "ses_a", "   "), { type: "quiet" }]).lines).toEqual(["done:1"])
})

test("closing the talk drops what waits", () => {
  const { lines, state } = run([news("e1", "ses_a", "One"), { type: "closed" }, { type: "quiet" }])

  expect(lines).toEqual([])
  expect(state.pending).toEqual([])
})

test("a title is read as plain words, at most about sixty letters", () => {
  expect(spokenTitle("```ts\ndeleteEverything()\n```\nFix **the** parser")).toBe("Fix the parser")
  expect(spokenTitle("[the parser](https://example.com/x) failed")).toBe("the parser failed")
  expect(spokenTitle("  many   spaces\tand\nlines ")).toBe("many spaces and lines")

  const long = spokenTitle("word ".repeat(30))
  expect(long.length).toBeLessThanOrEqual(TITLE)
  expect(long.endsWith("word")).toBe(true)
  expect(spokenTitle("x".repeat(TITLE * 2)).length).toBe(TITLE)
})
