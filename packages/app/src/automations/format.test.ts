import { afterEach, expect, setSystemTime, test } from "bun:test"
import type { AutomationInfo } from "@openrho/client/promise"
import { dict } from "@/runtime/i18n/en"
import { countdown, lateRunSentence, nextRuns, spentText, statusLabel, totalText, triggerLabel } from "./format"

// SAFETY: every key this file names is in the app's dictionary, and a missing one reads as itself.
const template = (key: string, params: Record<string, string | number> = {}) =>
  (dict[key as keyof typeof dict] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]))

// SAFETY: the helpers read only the language's intl(), t() and plural() for keys this file names.
const language = {
  intl: () => "en-US",
  t: (key: string, params: Record<string, string | number> = {}) => template(key, params),
  plural: (key: string, count: number, params: Record<string, string | number> = {}) =>
    template(`${key}.${count === 1 ? "one" : "other"}`, { ...params, count }),
} as Parameters<typeof triggerLabel>[1]

// SAFETY: triggerLabel reads only the trigger of a cron automation.
const row = (cron: string) => ({ trigger: { type: "cron", cron, tz: "UTC" }, tz: "UTC" }) as AutomationInfo

const label = (cron: string) => triggerLabel(row(cron), language)

test("labels minute lists that cover the whole hour as an interval", () => {
  expect(label("0,15,30,45 * * * *")).toBe("Every 15 minutes")
  expect(label("*/5 * * * *")).toBe("Every 5 minutes")
  expect(label("0,30 * * * *")).toBe("Every 30 minutes")
})

test("keeps the cron text when evenly spaced minutes skip part of the hour", () => {
  expect(label("0,15,30 * * * *")).toBe("0,15,30 * * * *")
  expect(label("0,20 * * * *")).toBe("0,20 * * * *")
})

afterEach(() => setSystemTime())

test("shows the next three cron and interval times in the automation zone", () => {
  setSystemTime(new Date("2026-12-23T06:30:00-07:00"))

  // SAFETY: nextRuns reads only the schedule fields supplied by this fixture.
  const cron = {
    ...row("0 14 * * *"),
    nextDueAt: Date.parse("2026-12-23T14:00:00Z"),
  } as AutomationInfo

  expect(nextRuns(cron)).toEqual([
    Date.parse("2026-12-23T14:00:00Z"),
    Date.parse("2026-12-24T14:00:00Z"),
    Date.parse("2026-12-25T14:00:00Z"),
  ])

  // SAFETY: nextRuns reads only the schedule fields supplied by this fixture.
  const every = {
    trigger: { type: "every", every: "30 minutes", tz: "America/Phoenix" },
    tz: "America/Phoenix",
    nextDueAt: Date.parse("2026-12-23T14:00:00Z"),
  } as AutomationInfo

  expect(nextRuns(every)).toEqual([
    Date.parse("2026-12-23T14:00:00Z"),
    Date.parse("2026-12-23T14:30:00Z"),
    Date.parse("2026-12-23T15:00:00Z"),
  ])
})

test("does not show runs after an automation expires", () => {
  // SAFETY: nextRuns reads only the schedule fields supplied by this fixture.
  const every = {
    trigger: { type: "every", every: "30 minutes", tz: "UTC" },
    tz: "UTC",
    nextDueAt: Date.parse("2026-12-23T14:00:00Z"),
    expires: Date.parse("2026-12-23T14:30:00Z"),
  } as AutomationInfo

  expect(nextRuns(every)).toEqual([Date.parse("2026-12-23T14:00:00Z"), Date.parse("2026-12-23T14:30:00Z")])
})

const nothing = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

test("what a run spent is its price, its tokens where there is no price, or not known", () => {
  expect(spentText({ tokens: nothing, cost: 0.25 }, language)).toBe("$0.25")
  expect(
    spentText({ tokens: { input: 1_200, output: 300, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 }, language),
  ).toBe("1.5K tokens")
  expect(spentText({ tokens: nothing, cost: 0 }, language)).toBe("nothing")
  expect(spentText(undefined, language)).toBeUndefined()
})

test("a total leaves out no run it could not count: one unknown run makes it not known", () => {
  expect(totalText({ tokens: nothing, cost: 0.5 }, 0, 2, language)).toBe("2 runs: $0.50")
  expect(totalText({ tokens: nothing, cost: 0.5 }, 1, 2, language)).toBe("Unknown")
  expect(totalText(undefined, 0, 0, language)).toBe("Unknown")
})

test("while a run goes on, the total says it is still counting instead of unknown", () => {
  expect(totalText(undefined, 1, 2, language, 0, true)).toBe("Counted when this run is done")
  // An older run nobody could read stays unknown, and a job at rest is unchanged.
  expect(totalText(undefined, 2, 3, language, 0, true)).toBe("Unknown")
  expect(totalText({ tokens: nothing, cost: 0.5 }, 0, 2, language, 0, true)).toBe("2 runs: $0.50")
})

test("a total never claims the runs from before their cost was kept", () => {
  expect(totalText({ tokens: nothing, cost: 0 }, 0, 5, language, 5)).toBe("Not kept for runs before this version")
  expect(totalText({ tokens: nothing, cost: 0.5 }, 0, 7, language, 5)).toBe("2 runs since this version: $0.50")
  expect(totalText(undefined, 1, 7, language, 5)).toBe("Unknown")
})

test("counts a waiting timer down without losing hours", () => {
  const now = Date.parse("2026-12-23T14:00:00Z")

  expect(countdown(now + 24_000, now)).toBe("0:24")
  expect(countdown(now + 245_000, now)).toBe("4:05")
  expect(countdown(now + 3_660_000, now)).toBe("1:01:00")
  expect(countdown(now - 1_000, now)).toBe("0:00")
})

test("says when a late run was missed and when it ran, in the automation's zone", () => {
  // SAFETY: lateRunSentence reads only the outcome, the two times and the zone.
  const late = {
    lastOutcome: "late",
    lastDueAt: Date.parse("2026-12-23T14:00:00Z"),
    lastRunAt: Date.parse("2026-12-23T16:20:00Z"),
    tz: "America/New_York",
  } as AutomationInfo

  expect(lateRunSentence(late, language)).toBe("Missed at 9:00 AM, ran at 11:20 AM")
})

test("names the day when a late run crossed midnight in its zone", () => {
  // SAFETY: lateRunSentence reads only the outcome, the two times and the zone.
  const late = {
    lastOutcome: "late",
    lastDueAt: Date.parse("2026-12-23T04:00:00Z"),
    lastRunAt: Date.parse("2026-12-23T16:20:00Z"),
    tz: "America/New_York",
  } as AutomationInfo

  expect(lateRunSentence(late, language)).toBe("Missed at Dec 22, 11:00 PM, ran at Dec 23, 11:20 AM")
})

test("a stopped one-shot reads Stopped, whether its row is paused or already done", () => {
  // SAFETY: statusLabel reads only the status and the last outcome.
  const stopped = { status: "done", lastOutcome: "stopped" } as AutomationInfo

  expect(statusLabel(stopped, language.t)).toBe("Stopped")
  expect(statusLabel({ ...stopped, status: "paused" }, language.t)).toBe("Stopped")
  expect(statusLabel({ ...stopped, lastOutcome: "fired" }, language.t)).toBe("Completed")
  // An active row's stopped mark is the run before it, not this one.
  expect(statusLabel({ ...stopped, status: "active" }, language.t)).toBe("Active")
})

test("says nothing for a run that came on time or kept no due time", () => {
  // SAFETY: lateRunSentence reads only the outcome, the two times and the zone.
  const row = {
    lastOutcome: "fired",
    lastDueAt: Date.parse("2026-12-23T14:00:00Z"),
    lastRunAt: Date.parse("2026-12-23T14:00:00Z"),
    tz: "UTC",
  } as AutomationInfo

  expect(lateRunSentence(row, language)).toBeUndefined()
  expect(lateRunSentence({ ...row, lastOutcome: "late", lastDueAt: undefined }, language)).toBeUndefined()
  expect(lateRunSentence({ ...row, lastOutcome: "late", lastRunAt: undefined }, language)).toBeUndefined()
})
