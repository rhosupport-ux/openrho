import { expect, test } from "bun:test"
import { instructionsShare } from "./instructions-share"

test("long instruction files are named only where the model is too small for them", () => {
  expect(instructionsShare(20_000, 8_000)).toBe(63)
  expect(instructionsShare(20_000, 200_000)).toBeUndefined()
  expect(instructionsShare(200_000, 8_000)).toBe(100)
  expect(instructionsShare(undefined, 8_000)).toBeUndefined()
  expect(instructionsShare(20_000, 0)).toBeUndefined()
})
