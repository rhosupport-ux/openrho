import { expect, test } from "bun:test"
import { transition, type State } from "./machine"
import type { GoOnProgram } from "./model"

const codex: GoOnProgram = { id: "codex", name: "Codex", path: "/usr/local/bin/codex" }

test("the sentence is asked before any work, and the button begins it", () => {
  const asking: State = { type: "asking", program: codex }
  expect(transition(asking, { type: "confirm" })).toEqual({ type: "working", program: codex, step: "writing" })
})

test("the work writes the hand-over first, then starts the terminal", () => {
  const writing: State = { type: "working", program: codex, step: "writing" }
  const starting = transition(writing, { type: "wrote" })
  expect(starting).toEqual({ type: "working", program: codex, step: "starting" })
  expect(transition(starting, { type: "started", clipboard: true })).toEqual({
    type: "done",
    program: codex,
    clipboard: true,
  })
})

test("a failure ends in a state a person can see and try again from", () => {
  const working: State = { type: "working", program: codex, step: "starting" }
  const failed = transition(working, { type: "failed", message: "no data folder" })
  expect(failed).toEqual({ type: "failed", program: codex, message: "no data folder" })
  expect(transition(failed, { type: "confirm" })).toEqual({ type: "working", program: codex, step: "writing" })
})

test("an event that does not apply leaves the same state object", () => {
  const asking: State = { type: "asking", program: codex }
  expect(transition(asking, { type: "wrote" })).toBe(asking)
  expect(transition(asking, { type: "started", clipboard: false })).toBe(asking)
  const done: State = { type: "done", program: codex, clipboard: false }
  expect(transition(done, { type: "confirm" })).toBe(done)
  expect(transition(done, { type: "started", clipboard: false })).toBe(done)
})
