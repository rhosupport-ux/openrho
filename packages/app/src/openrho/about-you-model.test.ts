import { expect, test } from "bun:test"
import { answered, missingSteps, transferAnswers } from "./about-you-model"
import type { Profile } from "@openrho/schema/rho-profile"

const profile: Profile = {
  role: "student", role_other: null, view_mode: null,
  answers: { openrho: { work: "games" } }, asked_by_app: "openrho", answered_at: "", revision: "a",
}

test("asks only unanswered steps and respects completion even after skips", () => {
  expect(missingSteps(profile)).toEqual(["view", "remember"])
  expect(missingSteps({ ...profile, answers: { openrho: { completed: true } } })).toEqual([])
})

test("moving device answers fills gaps without overwriting an account choice", () => {
  const account = { ...profile, role: "maker" as const, answers: { openrho: { remember: false } } }
  expect(transferAnswers(account, { ...profile, view_mode: "builder" })).toEqual({
    view_mode: "builder", answers: { work: "games" },
  })
})

test("a record that only says skipped is nothing to take along", () => {
  const skipped: Profile = {
    ...profile,
    role: null,
    role_other: null,
    view_mode: null,
    answers: { openrho: { completed: true } },
  }

  expect(answered(skipped)).toBe(false)
  expect(answered({ ...skipped, role: "student" })).toBe(true)
  expect(answered({ ...skipped, view_mode: "results" })).toBe(true)
})
