import { expect, test } from "bun:test"
import { createFirstMinuteState, transitionFirstMinute } from "./machine"

test("Skip leaves the introduction for model setup, never pairing", () => {
  const start = createFirstMinuteState()
  const welcome = transitionFirstMinute(start, { type: "skip" })
  expect(welcome.page).toBe("start")

  const work = transitionFirstMinute(start, { type: "show" })
  expect(work.page).toBe("work")
  expect(transitionFirstMinute(work, { type: "skip" }).page).toBe("start")
})

test("Back returns through the real history, including account and model doors", () => {
  const shown = transitionFirstMinute(createFirstMinuteState(), { type: "show" })
  const start = transitionFirstMinute(shown, { type: "go", page: "start" })
  const key = transitionFirstMinute(start, { type: "go", page: "key" })
  expect(transitionFirstMinute(key, { type: "back" }).page).toBe("start")
  expect(transitionFirstMinute(start, { type: "back" }).page).toBe("work")
})

test("a proven model goes on to the chats found on this computer, then ready", () => {
  const start = transitionFirstMinute(createFirstMinuteState(), { type: "go", page: "start" })
  const bring = transitionFirstMinute(start, { type: "model.ready", name: "OpenAI", next: "bring" })
  const ready = transitionFirstMinute(bring, { type: "go", page: "ready" })
  expect(bring.model).toEqual({ name: "OpenAI" })
  expect(ready.page).toBe("ready")
  expect(ready.model).toEqual({ name: "OpenAI" })
})
