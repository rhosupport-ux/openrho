import { describe, expect, it } from "bun:test"
import {
  barRows,
  newlyAsking,
  planLine,
  planName,
  shownPlans,
  sortedPlans,
  split,
  type LiveAgent,
  type LivePlan,
} from "./live-agents-model"

const NOW = Date.parse("2026-12-24T12:00:00Z")

const agent = (id: string, state: LiveAgent["state"], project = "/home/a/shop-site"): LiveAgent => ({
  harness: "claude",
  id: `claude:${id}`,
  externalID: id,
  project,
  title: id,
  state,
  updatedAt: NOW,
})

const plan = (more: Partial<LivePlan>): LivePlan => ({ harness: "claude", window: "five_hour", asOf: NOW, ...more })

describe("the left bar's agents", () => {
  it("shows at most three of those still in sight, and says how many more", () => {
    const rows = barRows([agent("a", "needs-you"), agent("b", "works"), agent("c", "works"), agent("d", "done")], NOW)
    expect(rows.shown.map((a) => a.externalID)).toEqual(["a", "b", "c"])
    expect(rows.more).toBe(1)
  })

  it("folds away what finished more than six hours ago", () => {
    const old = { ...agent("e", "done"), updatedAt: NOW - 7 * 3600_000 }
    const stuck = { ...agent("w", "works"), updatedAt: NOW - 7 * 3600_000 }
    expect(split([stuck, agent("d", "done"), old], NOW)).toEqual({ inSight: [stuck, agent("d", "done")], older: [old] })
    expect(barRows([old], NOW)).toEqual({ shown: [], more: 0 })
  })
})

describe("the plan line", () => {
  it("takes the window with the least left", () => {
    expect(planLine([plan({ leftPercent: 71 }), plan({ window: "week", leftPercent: 35 })], NOW)).toEqual(
      plan({ window: "week", leftPercent: 35 }),
    )
  })

  it("puts a used-up window first, however long ago it was read, until it is fresh again", () => {
    const out = plan({ window: "week", leftPercent: 0, resetsAt: NOW + 3600_000, asOf: NOW - 5 * 3600_000 })
    expect(planLine([plan({ leftPercent: 3 }), out], NOW)).toEqual(out)
    expect(sortedPlans([plan({ leftPercent: 71 }), out], NOW).map((p) => p.leftPercent)).toEqual([0, 71])
  })

  it("does not pick a figure that is old or no longer known", () => {
    expect(planLine([plan({ leftPercent: 5, asOf: NOW - 3 * 3600_000 }), plan({ window: "week" })], NOW)).toBeUndefined()
  })

  it("drops a figure whose window has started again since", () => {
    expect(shownPlans([plan({ leftPercent: 2, resetsAt: NOW - 1 })], NOW)).toEqual([plan({ resetsAt: NOW - 1 })])
  })

  it("names the account only when there are several", () => {
    const one = plan({ account: "a@example.com" })
    expect(planName(one, [one])).toBe("Claude")
    expect(planName(one, [one, plan({ account: "b@example.com" })])).toBe("Claude, a@example.com")
    const folder = plan({ harness: "codex", account: ".codex-2" })
    expect(planName(folder, [folder, plan({ harness: "codex", account: ".codex" })])).toBe("Codex, codex-2")
    expect(planName(plan({ harness: "codex" }), [])).toBe("Codex")
  })
})

describe("the ring", () => {
  it("rings once when an agent starts to ask, never on the first look, and not when it only finishes", () => {
    expect(newlyAsking(undefined, [agent("a", "needs-you")])).toBe(false)
    expect(newlyAsking([agent("a", "works")], [agent("a", "needs-you")])).toBe(true)
    expect(newlyAsking([agent("a", "needs-you")], [agent("a", "needs-you")])).toBe(false)
    expect(newlyAsking([agent("a", "works")], [agent("a", "done")])).toBe(false)
  })
})
