import { expect, test } from "bun:test"
import { dealState, transition } from "./front-machine"

test("a deal finishes only its own attempt, and searching cancels it", () => {
  const ready = dealState()
  const dealing = transition(ready, { type: "deal", still: false })
  expect(dealing).toEqual({ type: "dealing", attempt: 1 })

  const searching = transition(dealing, { type: "cancel" })
  expect(searching).toEqual({ type: "ready", attempt: 1 })
  expect(transition(searching, { type: "dealt", attempt: 1 })).toBe(searching)
  expect(transition(ready, { type: "deal", still: true })).toBe(ready)
})

test("a disposed deck ignores late animation events", () => {
  const dealing = transition(dealState(), { type: "deal", still: false })
  const disposed = transition(dealing, { type: "dispose" })
  expect(disposed).toEqual({ type: "disposed", attempt: 1 })
  expect(transition(disposed, { type: "dealt", attempt: 1 })).toBe(disposed)
  expect(transition(disposed, { type: "deal", still: false })).toBe(disposed)
})
