import { expect, test } from "bun:test"
import { OPENRHO_TIMELINE } from "./model"
import { openrhoTimeline } from "./view-mode"

test("thinking follows its own choice, and nothing else changes with it", () => {
  const { thinking: _, ...rest } = OPENRHO_TIMELINE
  expect(openrhoTimeline()).toBe(OPENRHO_TIMELINE)
  expect(openrhoTimeline("open")).toEqual({ ...rest, thinking: { placement: "grouped", details: "expanded" } })
  expect(openrhoTimeline("hidden")).toEqual({ ...rest, thinking: { placement: "hidden", details: "collapsed" } })
})
