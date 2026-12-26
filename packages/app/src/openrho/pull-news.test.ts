import { describe, expect, test } from "bun:test"
import { pullNews, seenBefore } from "./pull-news"
import type { Pull } from "./pull-words"

const pull = (fields: Partial<Pull> = {}): Pull => ({
  number: 7,
  title: "Fix the door",
  state: "open",
  url: "https://github.com/o/r/pull/7",
  branch: "fix",
  base: "main",
  author: "me",
  updatedAt: "2026-12-24T10:00:00Z",
  checks: { passed: 1, failed: 0, running: 2 },
  review: null,
  repo: "o/r",
  needsYou: false,
  ...fields,
})

const before = (item: Pull) => new Map([[item.url, item]])

const news = (was: Partial<Pull>, now: Partial<Pull>) => pullNews(before(pull(was)), [pull(now)]).map((item) => item.news)

describe("pullNews", () => {
  test("says nothing on the first look", () => {
    expect(pullNews(undefined, [pull({ state: "merged" })])).toEqual([])
  })

  test("tells of one that was open and went in, once", () => {
    expect(news({}, { state: "merged" })).toEqual(["merged"])
    expect(news({ state: "draft" }, { state: "merged" })).toEqual(["merged"])
    expect(news({ state: "merged" }, { state: "merged" })).toEqual([])
    expect(pullNews(new Map(), [pull({ state: "merged" })])).toEqual([])
  })

  test("tells of one that got stuck: a check failed, or a change was asked for", () => {
    const failed = { passed: 1, failed: 1, running: 0 }

    expect(news({}, { checks: failed })).toEqual(["stuck"])
    expect(news({}, { review: "changes_requested" })).toEqual(["stuck"])
    expect(news({ checks: failed }, { checks: failed })).toEqual([])
    expect(news({ review: "changes_requested" }, { review: "changes_requested" })).toEqual([])
  })

  test("says nothing of checks passing, or of one closed without going in", () => {
    expect(news({}, { checks: { passed: 3, failed: 0, running: 0 } })).toEqual([])
    expect(news({}, { state: "closed", review: "changes_requested" })).toEqual([])
  })
})

describe("seenBefore", () => {
  const newsAfter = (seen: ReadonlyMap<string, Pull> | undefined, fetched: readonly Pull[], now: Partial<Pull>) =>
    pullNews(seenBefore(seen, fetched), [pull(now)]).map((item) => item.news)

  test("compares a first look with what the app fetched before it", () => {
    expect(newsAfter(undefined, [pull({ state: "open" })], { state: "merged" })).toEqual(["merged"])
  })

  test("keeps what the watcher saw over a fetch from before its last look", () => {
    expect(newsAfter(before(pull({})), [pull({ state: "merged" })], { state: "merged" })).toEqual(["merged"])
  })

  test("tells of one another look fetched open, then this look found merged", () => {
    expect(newsAfter(new Map(), [pull({ state: "open" })], { state: "merged" })).toEqual(["merged"])
  })
})
