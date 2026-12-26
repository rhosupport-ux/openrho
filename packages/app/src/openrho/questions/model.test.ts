import { expect, test } from "bun:test"
import type { QuestionListRow } from "@openrho/client/promise"
import { inOrder, nextAfter, othersOpen, standsOpen } from "./model"

const entry = (id: string, more: Partial<QuestionListRow> = {}, asked = 0) => {
  const row: QuestionListRow = {
    id,
    revision: 0,
    state: "open",
    by: "chat",
    sessionID: "ses_a",
    words: id,
    multiple: false,
    ownWords: true,
    here: true,
    time: { asked, changed: asked },
    ...more,
  }

  return { key: id, row }
}
const keys = (entries: readonly { key: string }[]) => entries.map((item) => item.key)

test("open questions come first, the newest on top, and the person's own stand apart", () => {
  const parts = inOrder([
    entry("saved", { state: "saved" }, 9),
    entry("old", {}, 1),
    entry("new", {}, 2),
    entry("own", { by: "person" }, 3),
    entry("ended first", { state: "done", time: { asked: 8, changed: 8, answered: 10 } }),
    entry("ended last", { state: "done", time: { asked: 1, changed: 11 } }),
  ])
  expect(keys(parts.waiting)).toEqual(["new", "old", "saved"])
  expect(keys(parts.own)).toEqual(["own"])
  expect(keys(parts.done)).toEqual(["ended last", "ended first"])
})

test("counts only the unanswered ones of the same card", () => {
  const all = [
    entry("a", { group: "one" }),
    entry("b", { group: "one" }),
    entry("c", { group: "one", state: "saved" }),
    entry("d", { group: "one", sessionID: "ses_b" }),
    entry("e"),
  ]
  expect(othersOpen(all[0], all)).toBe(1)
  expect(othersOpen(all[4], all)).toBe(0)
})

test("a question that comes in does not take the place of the one that stands open", () => {
  const [a, b, secret] = [entry("a"), entry("b"), entry("secret", { here: false })]
  expect(standsOpen([secret, a, b], undefined, undefined)).toBe("a")
  expect(standsOpen([b, a], undefined, "a")).toBe("a")
  expect(standsOpen([b, a], "b", "a")).toBe("b")
  expect(standsOpen([b], "a", "a")).toBe("b")
  expect(standsOpen([secret], "secret", undefined)).toBeUndefined()
})

test("a saved one opens only when it is pressed", () => {
  const saved = entry("saved", { state: "saved" })
  expect(standsOpen([saved], undefined, "saved")).toBeUndefined()
  expect(standsOpen([saved], "saved", undefined)).toBe("saved")
})

test("after an answer the rest of its card comes next", () => {
  const first = entry("first", { group: "one" })
  expect(nextAfter(first, [entry("other"), first, entry("second", { group: "one" })])).toBe("second")
  expect(nextAfter(first, [entry("other"), first])).toBe("other")
  expect(nextAfter(first, [first, entry("secret", { here: false })])).toBeUndefined()
})
