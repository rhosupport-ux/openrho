import { expect, test } from "bun:test"
import { thoughtShows } from "./thought-time"

test("a finished thought shows with its text, or when it took a while and its maker kept it", () => {
  expect(thoughtShows({ text: "First" })).toBe(true)
  expect(thoughtShows({ text: "", time: { created: 0, completed: 8000 } })).toBe(true)
  expect(thoughtShows({ text: " ", time: { created: 0, completed: 400 } })).toBe(false)
  expect(thoughtShows({ text: "", time: { created: 0 } })).toBe(false)
})
