import { expect, test } from "bun:test"
import { createLines } from "./lines"

function setup() {
  const read: string[] = []
  let heard: string | undefined
  let end = () => {}

  const lines = createLines(
    (line) => {
      read.push(line.text)
      heard = undefined

      return new Promise<void>((resolve) => (end = resolve))
    },
    () => heard,
  )

  return {
    read,
    lines,
    over: async (key?: string) => {
      heard = key
      end()
      await Bun.sleep(0)
    },
  }
}

test("a line that follows waits until the one before was heard", async () => {
  const run = setup()
  run.lines.say({ key: "a", text: "One." }, true)
  run.lines.say({ key: "a:1", text: "Two." }, true)
  expect(run.read).toEqual(["One."])
  expect(run.lines.busy()).toBe(true)
  await run.over("a")
  expect(run.read).toEqual(["One.", "Two."])
})

test("another line takes the place at once and drops what waited", async () => {
  const run = setup()
  run.lines.say({ key: "a", text: "One." })
  run.lines.say({ key: "a:1", text: "Two." }, true)
  run.lines.say({ key: "b", text: "It failed." })
  await run.over("b")
  expect(run.read).toEqual(["One.", "It failed."])
})

test("a line somebody stopped takes its rest along", async () => {
  const run = setup()
  run.lines.say({ key: "a", text: "One." })
  run.lines.say({ key: "a:1", text: "Two." }, true)
  await run.over(undefined)
  expect(run.read).toEqual(["One."])
  run.lines.say({ key: "b", text: "Next." }, true)
  expect(run.read).toEqual(["One.", "Next."])
})
