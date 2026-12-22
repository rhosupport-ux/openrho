import { expect, test } from "bun:test"
import { missingSteps, transferAnswers } from "./about-you-model"
import type { Profile } from "@opencode/schema/rho-profile"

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
