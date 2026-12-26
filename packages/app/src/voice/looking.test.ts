import { beforeEach, expect, test } from "bun:test"
import { asking, blocked, lookAtWindow, seen, stopLooking } from "./looking"

const windows = [{ id: "window:1", name: "Roof quote", thumbnail: new Uint8Array([1]) }]

function source(open: { gone?: boolean; none?: boolean; refused?: boolean; broken?: boolean; title?: string } = {}) {
  const taken: string[] = []

  return {
    taken,
    list: async () => {
      if (open.broken) throw new Error("getSources failed")

      return { allowed: !open.refused, windows: open.none || open.refused ? [] : windows }
    },
    capture: async (id: string) => {
      taken.push(id)

      return open.gone
        ? null
        : { data: new Uint8Array([2]), mime: "image/jpeg" as const, name: open.title ?? "Roof quote" }
    },
  }
}

const idle = () => new AbortController().signal

const asked = async () => {
  await Promise.resolve()
  await Promise.resolve()

  return asking()!
}

beforeEach(() => stopLooking())

test("nothing is seen until the person picks a window, and then only that one", async () => {
  const screen = source()
  const look = lookAtWindow(screen, idle())
  const question = await asked()

  expect(screen.taken).toEqual([])
  question.answer(question.windows[0])
  expect(await look).toEqual({ name: "Roof quote", data: new Uint8Array([2]), mime: "image/jpeg" })
  expect(seen()?.name).toBe("Roof quote")
  expect(asking()).toBeUndefined()

  // The same talk does not ask again.
  await lookAtWindow(screen, idle())
  expect(screen.taken).toEqual(["window:1", "window:1"])
})

test("no is no: nothing is taken", async () => {
  const screen = source()

  const look = lookAtWindow(screen, idle())

  ;(await asked()).answer(null)
  expect(await look).toBe("refused")
  expect(screen.taken).toEqual([])
  expect(seen()).toBeUndefined()
})

test("one press stops it, also while he waits for the pick", async () => {
  const screen = source()
  const look = lookAtWindow(screen, idle())

  await asked()
  stopLooking()
  expect(await look).toBe("refused")
  expect(asking()).toBeUndefined()
})

test("a delegation that ends closes the question", async () => {
  const abort = new AbortController()
  const look = lookAtWindow(source(), abort.signal)

  await asked()
  abort.abort()
  expect(await look).toBe("refused")
  expect(asking()).toBeUndefined()
})

test("a window that closed is not swapped for another", async () => {
  const screen = source({ gone: true })

  const look = lookAtWindow(screen, idle())

  ;(await asked()).answer(windows[0])
  expect(await look).toBe("unavailable")
  expect(seen()).toBeUndefined()
  expect(await lookAtWindow(source({ none: true }), idle())).toBe("unavailable")
})

test("a computer that does not allow it says so, and asks nothing", async () => {
  expect(await lookAtWindow(source({ refused: true }), idle())).toBe("blocked")
  expect(blocked()).toBe(true)
  expect(asking()).toBeUndefined()
  stopLooking()
  expect(blocked()).toBe(false)
})

test("a list that fails ends as nothing to see, not as a broken call", async () => {
  expect(await lookAtWindow(source({ broken: true }), idle())).toBe("unavailable")
})

test("the strip names what stands in the window now", async () => {
  const look = lookAtWindow(source({ title: "Bank - Browser" }), idle())

  ;(await asked()).answer(windows[0])
  expect(await look).toMatchObject({ name: "Bank - Browser" })
  expect(seen()?.name).toBe("Bank - Browser")
})

// The question is only drawn. Somebody looking at another window hears of it through the app asking for attention.
test("says once that the question is up, and not for a window already picked", async () => {
  let asked = 0
  const screen = source()
  const look = lookAtWindow(screen, idle(), () => asked++)
  for (let pass = 0; pass < 20 && !asking(); pass++) await Promise.resolve()
  const question = asking()!

  expect(asked).toBe(1)
  question.answer(question.windows[0])
  await look
  await lookAtWindow(screen, idle(), () => asked++)
  expect(asked).toBe(1)
})
