import { expect, test } from "bun:test"
import type { Pull } from "./pull-words"
import { signOf } from "./pushed"

const pull = (over: Partial<Pull> = {}): Pull => ({
  number: 1,
  title: "A pull request",
  state: "open",
  url: "https://example.test/pull/1",
  branch: "work",
  base: "main",
  author: "person",
  updatedAt: "2026-12-24T00:00:00Z",
  checks: null,
  review: null,
  repo: "shop",
  needsYou: false,
  ...over,
})

const red = { passed: 0, failed: 2, running: 0 }

test("a conflict comes first, then checks failed, reviewed, open, pushed", () => {
  expect(signOf(undefined)).toBe("pushed")
  expect(signOf(pull({ conflict: true, checks: red, review: "approved" }))).toBe("conflict")
  expect(signOf(pull({ conflict: true, state: "draft" }))).toBe("conflict")
  expect(signOf(pull({ checks: red, review: "approved" }))).toBe("failed")
  expect(signOf(pull({ checks: red, review: "changes_requested" }))).toBe("failed")
  expect(signOf(pull({ review: "changes_requested" }))).toBe("changes")
  expect(signOf(pull({ checks: { passed: 0, failed: 0, running: 2 } }))).toBe("running")
  expect(signOf(pull({ review: "approved" }))).toBe("ready")
  expect(signOf(pull())).toBe("open")
  expect(signOf(pull({ state: "draft", checks: red }))).toBe("draft")
})

test("what is over says so, whatever its checks said last", () => {
  expect(signOf(pull({ state: "merged", checks: red, conflict: true }))).toBe("merged")
  expect(signOf(pull({ state: "merged", checks: red }), "https://example.test/live")).toBe("live")
  expect(signOf(pull({ state: "closed", checks: red, conflict: true }))).toBe("closed")
})
