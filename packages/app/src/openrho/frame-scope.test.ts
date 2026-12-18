import { describe, expect, test } from "bun:test"
import { createRoot, createSignal, onCleanup } from "solid-js"
import { whileFrame } from "./frame-scope"

describe("whileFrame", () => {
  test("makes the value once while the frame shows, whatever it reads, and disposes it when the frame goes", () => {
    const [wide, setWide] = createSignal(true)
    const [route, setRoute] = createSignal("a")
    const made: string[] = []
    const disposed: string[] = []

    createRoot((dispose) => {
      const value = whileFrame(wide, () => {
        // A signal read while making it must not make it again.
        const at = route()
        made.push(at)
        onCleanup(() => disposed.push(at))

        return at
      })

      expect(value()).toBe("a")
      setRoute("b")
      expect(made).toEqual(["a"])

      setWide(false)
      expect(value()).toBeUndefined()
      expect(disposed).toEqual(["a"])

      setWide(true)
      expect(value()).toBe("b")
      expect(made).toEqual(["a", "b"])
      dispose()
    })

    expect(disposed).toEqual(["a", "b"])
  })
})
