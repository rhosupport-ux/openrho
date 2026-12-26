import { expect, test } from "bun:test"
import { oneWindow } from "./one-window"

/** The platform's lock manager, as far as one name goes: one holder, the rest wait in turn. */
function locks() {
  let held = false
  const queue: (() => void)[] = []

  return {
    request(_name: string, options: { signal: AbortSignal }, run: () => Promise<void>) {
      const take = () => {
        held = true

        return run().then(() => {
          held = false
          queue.shift()?.()
        })
      }

      if (!held) return take()

      return new Promise<void>((resolve) => {
        const turn = () => void take().then(resolve)
        queue.push(turn)
        options.signal.addEventListener("abort", () => queue.splice(queue.indexOf(turn), 1))
      })
    },
  }
}

test("one window has it at a time, and the next takes over when it goes", async () => {
  const shared = locks()
  const had: string[] = []
  const first = oneWindow("ear", () => had.push("first"), shared)
  oneWindow("ear", () => had.push("second"), shared)

  expect(had).toEqual(["first"])
  first()
  await Bun.sleep(0)
  expect(had).toEqual(["first", "second"])
})

test("without a lock manager the window simply has it", () => {
  const had: string[] = []
  oneWindow("ear", () => had.push("only"), undefined)

  expect(had).toEqual(["only"])
})
