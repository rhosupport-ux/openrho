import { describe, expect, test } from "bun:test"
import {
  computerAddress,
  computersSource,
  initialComputers,
  selectComputers,
  transitionComputers,
  type Computer,
} from "./state"

const computer = (fields: Partial<Computer> = {}): Computer => ({
  id: "7f7c8f4a-0f6a-4f2e-9b3d-2d6c1b8a9e10",
  name: "Studio",
  online: true,
  ...fields,
})

const base = "http://127.0.0.1:4096"

describe("the account's computers as the server list shows them", () => {
  test("an online computer is ready, at its path on the local engine", () => {
    const entries = selectComputers(
      transitionComputers(initialComputers([]), { type: "answered", computers: [computer()] }),
      base,
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ id: computer().id, name: "Studio", state: "ready" })
    expect(entries[0].away).toBeUndefined()
    expect(entries[0].url).toBe(`${base}/api/experimental/rhobear/computers/${computer().id}/c`)
  })

  test("an away computer is stopped, and says why", () => {
    const entries = selectComputers(
      transitionComputers(initialComputers([]), {
        type: "answered",
        computers: [
          computer({ online: false, away: "closed" }),
          computer({ id: "b", name: "Laptop", online: false, away: "switched_off" }),
        ],
      }),
      base,
    )

    expect(entries.map((entry) => [entry.state, entry.away])).toEqual([
      ["stopped", "closed"],
      ["stopped", "switched_off"],
    ])
  })

  test("an offline computer without a reason says it has no connection", () => {
    const entries = selectComputers(
      transitionComputers(initialComputers([]), { type: "answered", computers: [computer({ online: false })] }),
      base,
    )

    expect(entries[0]).toMatchObject({ state: "stopped", away: "lost" })
  })

  test("a failed read keeps the last list, as stopped", () => {
    const answered = transitionComputers(initialComputers([]), {
      type: "answered",
      computers: [computer(), computer({ id: "b", name: "Laptop" })],
    })

    const failed = transitionComputers(answered, { type: "failed" })
    const entries = selectComputers(failed, base)

    expect(entries.map((entry) => entry.id)).toEqual([computer().id, "b"])
    expect(entries.map((entry) => entry.state)).toEqual(["stopped", "stopped"])
    expect(entries.map((entry) => entry.away)).toEqual(["lost", "lost"])
  })

  test("a failed read before any answer changes nothing", () => {
    const state = initialComputers([computer()])

    expect(transitionComputers(state, { type: "failed" })).toBe(state)
  })

  test("a good answer without a computer removes it", () => {
    const first = transitionComputers(initialComputers([]), {
      type: "answered",
      computers: [computer(), computer({ id: "b", name: "Laptop" })],
    })

    const second = transitionComputers(first, { type: "answered", computers: [computer({ id: "b", name: "Laptop" })] })

    expect(selectComputers(second, base).map((entry) => entry.id)).toEqual(["b"])
  })

  test("signed out removes every computer", () => {
    const answered = transitionComputers(initialComputers([]), { type: "answered", computers: [computer()] })
    const signedOut = transitionComputers(answered, { type: "signed-out" })

    expect(selectComputers(signedOut, base)).toEqual([])
  })

  test("a stored list shows stopped until this window's first answer", () => {
    const state = initialComputers([computer()])

    expect(selectComputers(state, base)[0]).toMatchObject({ state: "stopped", away: "lost" })
    expect(
      selectComputers(transitionComputers(state, { type: "answered", computers: [computer()] }), base)[0].state,
    ).toBe("ready")
  })

  test("an answer with the same list changes nothing, so the stored list is not written again", () => {
    const first = transitionComputers(initialComputers([]), {
      type: "answered",
      computers: [computer(), computer({ id: "b", name: "Laptop", online: false, away: "closed" })],
    })

    // Every focus and every ten seconds the list is asked again; the same answer must not churn the window or its store.
    const again = transitionComputers(first, {
      type: "answered",
      computers: [computer(), computer({ id: "b", name: "Laptop", online: false, away: "closed" })],
    })

    expect(again).toBe(first)
  })

  test("a restarted engine gives the new address", () => {
    const state = transitionComputers(initialComputers([]), { type: "answered", computers: [computer()] })

    expect(selectComputers(state, "http://127.0.0.1:5001")[0].url).toBe(
      `http://127.0.0.1:5001/api/experimental/rhobear/computers/${computer().id}/c`,
    )
    expect(computerAddress("http://127.0.0.1:5001/", "a b")).toBe(
      "http://127.0.0.1:5001/api/experimental/rhobear/computers/a%20b/c",
    )
  })
})

test("startup never waits for the account: the source is ready before the first answer", () => {
  const source = computersSource(initialComputers([computer()]), base)

  expect(source.ready).toBe(true)
  expect(source.entries.map((entry) => entry.id)).toEqual([computer().id])
})
