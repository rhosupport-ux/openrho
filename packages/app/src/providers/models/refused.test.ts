import { describe, expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { holds, allRefused, chosenModel, createTrial, handPicked, nextTrial, preferWorking, testable } from "./refused"

const chutes = { providerID: "chutes", modelID: "a" }

const google = { providerID: "google", modelID: "b" }

describe("the silent default", () => {
  test("passes over a provider that refused while another can answer", () => {
    expect(preferWorking([chutes, google], (id) => (id === "chutes" ? "credit" : undefined))).toBe(google)
    expect(preferWorking([chutes, google], () => undefined)).toBe(chutes)
  })
  test("with two dead keys and nothing else it picks no model, and names both", () => {
    const dead = () => "key" as const

    const connected = [
      { id: "chutes", name: "Chutes", models: { a: {} } },
      { id: "deepinfra", name: "Deep Infra", models: { b: {} } },
      { id: "empty", name: "No models", models: {} },
    ]

    expect(preferWorking([chutes, { providerID: "deepinfra", modelID: "b" }], dead)).toBeUndefined()
    expect(allRefused(connected, (id) => (id === "empty" ? undefined : "key"))).toEqual([
      { id: "chutes", name: "Chutes", reason: "key" },
      { id: "deepinfra", name: "Deep Infra", reason: "key" },
    ])
    // One that works, or nothing connected at all, is not this case.
    expect(allRefused(connected, (id) => (id === "chutes" ? "key" : undefined))).toEqual([])
    expect(allRefused([], dead)).toEqual([])
  })
  test("a model kept from before, whose provider refuses, is nobody's choice; one picked by hand now stays", () => {
    const dead = () => "key" as const

    expect(chosenModel([chutes, undefined, google], dead)).toBeUndefined()
    // The next one in line that can answer takes its place.
    expect(chosenModel([chutes, google], (id) => (id === "chutes" ? "key" : undefined))).toBe(google)
    // Working, or topped up again: it is theirs as before.
    expect(chosenModel([chutes, google], () => undefined)).toBe(chutes)

    handPicked.add(google)
    expect(chosenModel([chutes, google], dead)).toBe(google)
    expect(chosenModel([{ providerID: "google", modelID: "other" }], dead)).toBeUndefined()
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

  test("two dead keys are each tried once, one after the other, then nothing is left to wait for", async () => {
    const ran: string[] = []
    const target = (id: string) => ({ id, run: async () => ran.push(id) < 0 })
    const dead = [target("both-chutes"), target("both-deepinfra")]

    const { trying, dispose } = createRoot((dispose) => ({
      trying: createTrial({ target: () => nextTrial(dead) }),
      dispose,
    }))

    expect(trying()).toBe(true)
    await flush()
    await flush()
    await flush()
    expect(ran).toEqual(["both-chutes", "both-deepinfra"])
    expect(trying()).toBe(false)
    dispose()
  })

  test("a send waits from the first moment, over each dead key, until one is known to work", async () => {
    const answers = new Map<string, () => void>()

    const target = (id: string) => ({
      id,
      run: () => new Promise<boolean>((resolve) => answers.set(id, () => resolve(true))),
    })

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
    // The wait is over, but nothing has said yes: only the person may send to it.
    expect(hangs.unproven()).toBe(true)
    expect(none.unproven()).toBe(false)
    dispose()
  })

  test("only a yes proves a model: a try that ends without one does not", async () => {
    const { yes, no, breaks, dispose } = createRoot((dispose) => ({
      yes: createTrial({ target: () => nextTrial([{ id: "proof-yes", run: async () => true }]) }),
      no: createTrial({ target: () => nextTrial([{ id: "proof-no", run: async () => false }]) }),
      breaks: createTrial({
        target: () => nextTrial([{ id: "proof-breaks", run: () => Promise.reject(new Error()) }]),
      }),
      dispose,
    }))

    expect(yes.unproven()).toBe(true)
    await flush()
    await flush()
    expect([yes(), no(), breaks()]).toEqual([false, false, false])
    expect([yes.unproven(), no.unproven(), breaks.unproven()]).toEqual([false, true, true])
    dispose()
  })
})

test("a no-credit refusal ends when the account has credit or a plan again, a rejected key does not", () => {
  expect(holds("credit", "RHOBEAR · $0.00 left")).toBe("credit")
  expect(holds("credit", "RHOBEAR · 3,000 plan credits left")).toBeUndefined()
  expect(holds("credit", "RHOBEAR · $10.00 left")).toBeUndefined()
  expect(holds("credit", "Google")).toBe("credit")
  expect(holds("key", "RHOBEAR · $10.00 left")).toBe("key")
})
