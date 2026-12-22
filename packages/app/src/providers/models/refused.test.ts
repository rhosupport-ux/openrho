import { describe, expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { createTrial, preferWorking, testable } from "./refused"

const chutes = { providerID: "chutes", modelID: "a" }
const google = { providerID: "google", modelID: "b" }

describe("the silent default", () => {
  test("passes over a provider that refused while another can answer", () => {
    expect(preferWorking([chutes, google], (id) => (id === "chutes" ? "credit" : undefined))).toBe(google)
    expect(preferWorking([chutes, google], () => undefined)).toBe(chutes)
  })
  test("keeps the first when every provider refused, rather than having no model", () => {
    expect(preferWorking([chutes, google], () => "credit")).toBe(chutes)
    expect(preferWorking([], () => "credit")).toBeUndefined()
  })
  test("a key is tested before it is trusted; a signed-in plan is not", () => {
    expect(testable({ type: "env", name: "CHUTES_API_KEY" })).toBe(true)
    expect(testable({ type: "credential", id: "cred_1", label: "x", method: "key" })).toBe(true)
    expect(testable({ type: "credential", id: "cred_1", label: "x", method: "oauth" })).toBe(false)
    expect(testable(undefined)).toBe(false)
  })
})

describe("trying the silent default", () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  test("a send waits from the first moment, over each dead key, until one is known to work", async () => {
    const answers = new Map<string, () => void>()
    const target = (id: string) => ({ id, run: () => new Promise<void>((resolve) => answers.set(id, resolve)) })
    const [current, setCurrent] = createSignal<ReturnType<typeof target> | "unknown" | undefined>("unknown")
    const { trying, dispose } = createRoot((dispose) => ({ trying: createTrial({ target: current }), dispose }))

    expect(trying()).toBe(true)
    setCurrent(target("wait-dead"))
    await flush()
    expect(trying()).toBe(true)
    setCurrent(target("wait-works"))
    answers.get("wait-dead")?.()
    await flush()
    expect(trying()).toBe(true)
    answers.get("wait-works")?.()
    await flush()
    expect(trying()).toBe(false)
    // Known now, so going back to one already tried does not wait again.
    setCurrent(target("wait-dead"))
    expect(trying()).toBe(false)
    dispose()
  })

  test("nothing to try means no wait, and a provider that never answers holds a send only so long", async () => {
    const { none, hangs, dispose } = createRoot((dispose) => ({
      none: createTrial({ target: () => undefined }),
      hangs: createTrial({ target: () => ({ id: "wait-hangs", run: () => new Promise(() => {}) }), limit: 20 }),
      dispose,
    }))

    expect(none()).toBe(false)
    await flush()
    expect(hangs()).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(hangs()).toBe(false)
    dispose()
  })
})
