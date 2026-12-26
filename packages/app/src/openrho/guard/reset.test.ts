import { describe, expect, test } from "bun:test"
import { armed, IDLE_RESET, resetOf, RESET_WAIT_MS } from "./reset"

describe("resetOf", () => {
  test("the first press only arms it", () => {
    const first = resetOf(IDLE_RESET, { at: 1_000 })
    expect(first.run).toBe(false)
    expect(first.state).toEqual({ status: "armed", at: 1_000 })
  })

  test("the second press takes everything back and leaves the button as it was", () => {
    const pressed = resetOf(IDLE_RESET, { at: 1_000 }).state
    const second = resetOf(pressed, { at: 3_000 })
    expect(second.run).toBe(true)
    expect(second.state).toEqual(IDLE_RESET)
  })

  test("a press long after the first only arms it again", () => {
    const pressed = resetOf(IDLE_RESET, { at: 1_000 }).state
    const late = resetOf(pressed, { at: 1_000 + RESET_WAIT_MS + 1 })
    expect(late.run).toBe(false)
    expect(late.state).toEqual({ status: "armed", at: 1_000 + RESET_WAIT_MS + 1 })
  })

  test("after the wait the button says Remove All again", () => {
    const first = resetOf(IDLE_RESET, { at: 1_000 })
    expect(armed(first.state, 1_000 + RESET_WAIT_MS)).toBe(true)
    expect(armed(first.state, 1_000 + RESET_WAIT_MS + 1)).toBe(false)
  })

  test("after it has run, the next press arms it again", () => {
    const pressed = resetOf(IDLE_RESET, { at: 1_000 }).state
    const done = resetOf(pressed, { at: 2_000 })
    expect(resetOf(done.state, { at: 2_500 })).toEqual({ state: { status: "armed", at: 2_500 }, run: false })
  })
})
