import { describe, expect, test } from "bun:test"
import { START, transition } from "./machine"

const kinds = (step: ReturnType<typeof transition>) => step.effects.map((effect) => effect.type)

const key = "ses_1\u0000call_1"

const other = "ses_2\u0000call_2"

const answer = (at = key, words = "The red one") => transition(START, { type: "answer", key: at, words })

describe("an answer", () => {
  test("is sent once, even when the button is pressed twice", () => {
    const first = answer()

    expect(first.state.phase).toBe("sending")
    expect(first.state.key).toBe(key)
    expect(first.state.words).toBe("The red one")
    expect(first.effects).toEqual([{ type: "send", key, words: "The red one" }])

    const second = transition(first.state, { type: "answer", key, words: "The red one" })

    expect(second.state).toBe(first.state)
    expect(second.effects).toEqual([])
  })

  test("is not sent when the box is empty", () => {
    expect(answer(key, "  ").state).toBe(START)
    expect(answer(key, "  ").effects).toEqual([])
  })

  test("that fails keeps the words and the card, and can be tried again", () => {
    const failed = transition(answer().state, { type: "send.failed", key, reason: "Offline." })

    expect(failed.state.phase).toBe("failed")
    expect(failed.state.key).toBe(key)
    expect(failed.state.words).toBe("The red one")
    expect(failed.state.reason).toBe("Offline.")
    expect(failed.state.failure).toBe("send")
    expect(kinds(failed)).toEqual([])

    const again = transition(failed.state, { type: "answer", key, words: "The red one" })

    expect(again.state.phase).toBe("sending")
    expect(kinds(again)).toEqual(["send"])
  })

  test("takes the card away once the chat took it, and cannot be undone", () => {
    const taken = transition(answer().state, { type: "answered", key })

    expect(taken.state.phase).toBe("reading")
    expect(taken.state.key).toBeUndefined()
    expect(taken.state.words).toBe("")
    expect(taken.state.taken).toEqual([key])
    expect(transition(taken.state, { type: "undo", key }).effects).toEqual([])
    expect(transition(taken.state, { type: "undo", key }).state.taken).toEqual([key])
  })
})

describe("a result for another card", () => {
  test("does not answer the card that is still being sent", () => {
    const sending = answer().state

    expect(transition(sending, { type: "answered", key: other }).state).toBe(sending)
    expect(transition(sending, { type: "send.failed", key: other, reason: "Offline." }).state).toBe(sending)
  })

  test("does not take Done for the card that is still being taken", () => {
    const clearing = transition(START, { type: "done", key }).state

    expect(transition(clearing, { type: "cleared", key: other, metadata: {} }).state).toBe(clearing)
    expect(transition(clearing, { type: "clear.failed", key: other, reason: "No room." }).state).toBe(clearing)
  })

  test("keeps a failure on its own card, and Later moves the page off it", () => {
    const failed = transition(answer().state, { type: "send.failed", key, reason: "Offline." })

    expect(failed.state.key).toBe(key)
    expect(transition(failed.state, { type: "answered", key: other }).state).toBe(failed.state)
    expect(transition(failed.state, { type: "later", key }).state.key).toBeUndefined()
    expect(transition(failed.state, { type: "later", key }).state.failure).toBeUndefined()
  })
})

describe("no-op events", () => {
  test("undo on a card the chat took returns the same state", () => {
    const taken = transition(answer().state, { type: "answered", key }).state
    const undo = transition(taken, { type: "undo", key })

    expect(undo.effects).toEqual([])
    expect(undo.state).toBe(taken)
  })

  test("a restored event for a key nobody is restoring returns the same state", () => {
    const restored = transition(START, { type: "restored", key })

    expect(restored.state).toBe(START)
  })

  test("a restore failure for a key nobody is restoring returns the same state", () => {
    const failed = transition(START, { type: "restore.failed", key })

    expect(failed.state).toBe(START)
  })
})

describe("Done", () => {
  const key = "ses_1\u0000call_1"
  const saved = { notification: { always: true } }

  test("takes the card away and can be put back", () => {
    const clearing = transition(START, { type: "done", key })

    expect(clearing.state.phase).toBe("clearing")
    expect(clearing.effects).toEqual([{ type: "clear", key }])

    const done = transition(clearing.state, { type: "cleared", key, metadata: saved })

    expect(done.state.phase).toBe("reading")
    expect(done.state.taken).toEqual([key])
    expect(done.state.saved[key]).toEqual(saved)

    const undo = transition(done.state, { type: "undo", key })

    expect(undo.effects).toEqual([{ type: "restore", key, metadata: saved }])
    expect(undo.state.restoring).toEqual([key])

    const restored = transition(undo.state, { type: "restored", key })

    expect(restored.state.taken).toEqual([])
    expect(restored.state.saved).toEqual({})
    expect(restored.state.restoring).toEqual([])
  })

  test("writes once when Undo is pressed twice", () => {
    const done = transition(
      transition(START, { type: "done", key }).state,
      { type: "cleared", key, metadata: saved },
    ).state

    const undo = transition(done, { type: "undo", key })

    expect(transition(undo.state, { type: "undo", key }).effects).toEqual([])
  })

  test("that fails leaves the card and says why", () => {
    const clearing = transition(START, { type: "done", key }).state
    const failed = transition(clearing, { type: "clear.failed", key, reason: "No room." })

    expect(failed.state.phase).toBe("failed")
    expect(failed.state.reason).toBe("No room.")
    expect(failed.state.failure).toBe("clear")
  })

  test("cannot be pressed twice while it is being taken", () => {
    const clearing = transition(START, { type: "done", key }).state

    expect(transition(clearing, { type: "done", key }).effects).toEqual([])
  })
})

describe("Later", () => {
  test("is not taken while an answer is being sent", () => {
    const sending = answer().state

    expect(transition(sending, { type: "later", key }).state).toBe(sending)
  })

  test("is not taken while Done is being taken", () => {
    const clearing = transition(START, { type: "done", key }).state

    expect(transition(clearing, { type: "later", key }).state).toBe(clearing)
  })

  test("puts the card off and can be undone", () => {
    const later = transition(START, { type: "later", key })

    expect(later.state.later).toEqual([key])
    expect(kinds(later)).toEqual([])

    const undo = transition(later.state, { type: "undo", key })

    expect(undo.state.later).toEqual([])
    expect(kinds(undo)).toEqual([])
  })

  test("puts a card that was put off again at the end", () => {
    const first = transition(START, { type: "later", key: "a" }).state
    const second = transition(first, { type: "later", key: "b" }).state
    const again = transition(second, { type: "later", key: "a" })

    expect(again.state.later).toEqual(["b", "a"])
  })
})
