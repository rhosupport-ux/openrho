import { describe, expect, test } from "bun:test"
import { callCost } from "./cost"

const plan = { balanceUsd: 4.12, voice: { seconds: 3120, resetsAt: "2026-12-25T00:00:00Z" } }
const hosted = { whole: false, ownEars: false, ownMouth: false, hears: "rhobear", speaks: "rhobear" } as const

describe("what listening and speaking cost in a call", () => {
  test("today's free voice of a plan is what a RHOBEAR call draws on first", () => {
    expect(callCost({ ...hosted, credit: plan })).toEqual({ type: "free", seconds: 3120 })
  })

  test("once the free voice is gone, or without a plan, it is the credit", () => {
    expect(callCost({ ...hosted, credit: { balanceUsd: 4.12, voice: { ...plan.voice, seconds: 0 } } })).toEqual({
      type: "credit",
      usd: 4.12,
    })
    expect(callCost({ ...hosted, credit: { balanceUsd: 0.5 } })).toEqual({ type: "credit", usd: 0.5 })
  })

  test("one of the two through RHOBEAR is enough to count it", () => {
    expect(callCost({ ...hosted, hears: "local", credit: plan })).toEqual({ type: "free", seconds: 3120 })
    expect(callCost({ ...hosted, ownEars: true, credit: plan })).toEqual({ type: "free", seconds: 3120 })
  })

  test("an own key is not charged, a chosen maker for both or one model for both", () => {
    expect(callCost({ ...hosted, ownEars: true, ownMouth: true, credit: plan })).toEqual({ type: "own" })
    expect(callCost({ ...hosted, whole: true, credit: plan })).toEqual({ type: "own" })
    expect(callCost({ ...hosted, ownMouth: true, hears: "local", credit: plan })).toEqual({ type: "own" })
  })

  test("both on this computer is free", () => {
    expect(callCost({ ...hosted, hears: "local", speaks: "local", credit: plan })).toEqual({ type: "here" })
  })

  test("a voice switched off costs nothing: only the listening is counted", () => {
    expect(callCost({ ...hosted, hears: "local", speaks: "off", credit: plan })).toEqual({ type: "hearing" })
    expect(callCost({ ...hosted, speaks: "off", credit: plan })).toEqual({ type: "free", seconds: 3120 })
  })

  test("says nothing while it does not know", () => {
    expect(callCost(hosted)).toBeUndefined()
    expect(callCost({ whole: false, ownEars: false, ownMouth: false })).toBeUndefined()
    expect(callCost({ ...hosted, speaks: undefined, hears: "local" })).toBeUndefined()
  })
})
