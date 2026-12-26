import { expect, test } from "bun:test"
import { initialReadQueue, transitionReadQueue, type ReadQueueItem, type ReadQueueState } from "./queue-machine"

const item = (id: string, question: number): ReadQueueItem => ({ id, message: "answer", question, text: `say ${id}` })

test("plays sentences in order within one question", () => {
  const first = transitionReadQueue(initialReadQueue, { type: "offer", item: item("one", 1) })
  const second = transitionReadQueue(first.state, { type: "offer", item: item("two", 1) })

  expect(second.state).toEqual({ type: "speaking", current: item("one", 1), pending: [item("two", 1)] })
  expect(transitionReadQueue(second.state, { type: "settled", id: "one" })).toEqual({
    state: { type: "speaking", current: item("two", 1), pending: [] },
    effects: [{ type: "read", item: item("two", 1) }],
  })
})

test("a newer question replaces the current reading and every older pending sentence", () => {
  const first = transitionReadQueue(initialReadQueue, { type: "offer", item: item("one", 1) }).state
  const queued = transitionReadQueue(first, { type: "offer", item: item("two", 1) }).state

  expect(transitionReadQueue(queued, { type: "offer", item: item("new", 2) })).toEqual({
    state: { type: "speaking", current: item("new", 2), pending: [] },
    effects: [{ type: "stop" }, { type: "read", item: item("new", 2) }],
  })
})

test("an older completion cannot disturb the newer reading", () => {
  const state: ReadQueueState = { type: "speaking", current: item("new", 2), pending: [] }

  expect(transitionReadQueue(state, { type: "settled", id: "old" })).toEqual({ state, effects: [] })
  expect(transitionReadQueue(state, { type: "silence" })).toEqual({
    state: initialReadQueue,
    effects: [{ type: "stop" }],
  })
})

test("what is already written is read in one piece, up to another answer or voice", () => {
  const items = [item("one", 1), item("two", 1), item("three", 1), { ...item("four", 1), voice: "alba" }]

  const state = items.reduce(
    (now, next) => transitionReadQueue(now, { type: "offer", item: next }).state,
    initialReadQueue,
  )

  expect(transitionReadQueue(state, { type: "settled", id: "one" }).state).toEqual({
    type: "speaking",
    current: { ...item("two", 1), text: "say two say three" },
    pending: [{ ...item("four", 1), voice: "alba" }],
  })
})
