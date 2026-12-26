import { expect, test } from "bun:test"
import { softwareDrawn } from "./graphics"

test("the dots stand still where the processor would draw them, and the probe lets its context go", () => {
  const asked: unknown[] = []
  let let_go = 0
  const context = { getExtension: () => ({ loseContext: () => let_go++ }) }
  const canvas = (answer: unknown) =>
    ({ getContext: (...args: unknown[]) => (asked.push(args), answer) }) as unknown as HTMLCanvasElement

  expect(softwareDrawn(canvas(null))).toBe(true)
  expect(softwareDrawn(canvas(context))).toBe(false)
  expect(asked[0]).toEqual(["webgl2", { failIfMajorPerformanceCaveat: true }])
  expect(let_go).toBe(1)
})
