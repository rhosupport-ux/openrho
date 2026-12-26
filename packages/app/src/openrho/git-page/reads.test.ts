import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { createOpenLook } from "./reads"

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test("nothing is asked while the page is closed, and Look Again asks only while it is open", async () => {
  const [open, setOpen] = createSignal(false)
  let asked = 0
  let look!: ReturnType<typeof createOpenLook>

  const dispose = createRoot((dispose) => {
    look = createOpenLook({ look: () => void asked++, open })

    return dispose
  })

  expect(asked).toBe(0)
  look.again()
  expect(asked).toBe(0)

  setOpen(true)
  await flush()
  expect(asked).toBe(1)

  look.again()
  expect(asked).toBe(2)

  setOpen(false)
  await flush()
  expect(asked).toBe(2)

  look.again()
  expect(asked).toBe(2)

  dispose()
  expect(asked).toBe(2)
})
