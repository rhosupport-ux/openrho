import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { awaitingFirstWord, createSlowAnswer } from "./slow-answer"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test("a turn waits for its first word until the model gives anything, and not while the person is asked", () => {
  const turn = { id: "msg_1", busy: true, blocked: false, answers: [] }

  expect(awaitingFirstWord(turn)).toBe("msg_1")
  expect(awaitingFirstWord({ ...turn, answers: [{ content: [] }] })).toBe("msg_1")
  expect(awaitingFirstWord({ ...turn, answers: [{ content: [{ type: "reasoning" }] }] })).toBeUndefined()
  // A later step without content follows an answer, so it is not the first word.
  expect(awaitingFirstWord({ ...turn, answers: [{ content: [{ type: "tool" }] }, { content: [] }] })).toBeUndefined()
  // A retry has its own words, which say more.
  expect(awaitingFirstWord({ ...turn, answers: [{ content: [], retry: {} }] })).toBeUndefined()
  // An answer that failed is over; a message sent after it still projects here until it is delivered.
  expect(awaitingFirstWord({ ...turn, answers: [{ content: [], error: {} }] })).toBeUndefined()
  expect(awaitingFirstWord({ ...turn, blocked: true })).toBeUndefined()
  expect(awaitingFirstWord({ ...turn, busy: false })).toBeUndefined()
  expect(awaitingFirstWord({ ...turn, id: undefined })).toBeUndefined()
})

test("the line shows after the limit, goes at the first word, and starts over for the next message", async () => {
  const [waiting, setWaiting] = createSignal<string | undefined>("msg_1")
  const { slow, dispose } = createRoot((dispose) => ({ slow: createSlowAnswer(waiting, 40), dispose }))

  await wait(10)
  expect(slow()).toBe(false)
  await wait(60)
  expect(slow()).toBe(true)
  setWaiting(undefined)
  await wait(0)
  expect(slow()).toBe(false)
  setWaiting("msg_2")
  await wait(10)
  expect(slow()).toBe(false)
  await wait(60)
  expect(slow()).toBe(true)
  dispose()
})
