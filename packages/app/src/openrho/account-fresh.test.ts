import { expect, test } from "bun:test"
import { asksAgain } from "./account-fresh"

test("coming back to the window reads the account again, but not on every flick between windows", () => {
  expect(asksAgain({ last: 0, now: 6_000, focused: true, empty: false })).toBe(true)
  expect(asksAgain({ last: 0, now: 2_000, focused: true, empty: true })).toBe(false)
})

test("an account out of credit is read again by itself, so a plan bought elsewhere shows up; one with credit is not", () => {
  expect(asksAgain({ last: 0, now: 31_000, focused: false, empty: true })).toBe(true)
  expect(asksAgain({ last: 0, now: 10_000, focused: false, empty: true })).toBe(false)
  expect(asksAgain({ last: 0, now: 90_000, focused: false, empty: false })).toBe(false)
})
