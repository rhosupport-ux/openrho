import { expect, test } from "bun:test"
import { microphoneLine } from "./one-microphone"

const soon = () => new Promise((resolve) => setTimeout(resolve, 30))

// Two windows of the app: one computer has one pair of ears.
test("whoever takes the microphone tells the other windows, and never itself", async () => {
  const [one, two] = [microphoneLine("test.one"), microphoneLine("test.one")]
  const lost: string[] = []
  one.onTaken(() => lost.push("one"))
  const stop = two.onTaken(() => lost.push("two"))

  two.take()
  await soon()
  expect(lost).toEqual(["one"])

  one.take()
  await soon()
  expect(lost).toEqual(["one", "two"])

  stop()
  one.take()
  await soon()
  expect(lost).toEqual(["one", "two"])
})
