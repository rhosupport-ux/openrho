import { expect, test } from "bun:test"
import {
  FIRST_MS,
  INITIAL_SOON_STATE,
  MOST,
  QUIET_MS,
  STILL_MS,
  transitionSoon,
  type SoonEvent,
  type SoonState,
} from "./soon"

function run(events: readonly SoonEvent[]) {
  const said: string[] = []
  let state: SoonState = INITIAL_SOON_STATE

  for (const event of events) {
    const next = transitionSoon(state, event)
    state = next.state
    next.effects.forEach((effect) => said.push(effect.word))
  }

  return { said, state }
}

test("a question with no answer says one short word after about a second", () => {
  expect(
    run([
      { type: "asked", now: 0 },
      { type: "time", now: FIRST_MS - 1 },
    ]).said,
  ).toEqual([])

  const { said, state } = run([
    { type: "asked", now: 0 },
    { type: "time", now: FIRST_MS },
  ])

  expect(said).toEqual(["mmhm"])
  expect(state.status).toBe("waiting")
  expect(state.status === "waiting" && state.said).toBe(1)
})

test("an answer that comes sooner is not spoken over", () => {
  expect(run([{ type: "asked", now: 0 }, { type: "answered" }, { type: "time", now: STILL_MS * 3 }]).said).toEqual([])
  expect(run([{ type: "asked", now: 0 }, { type: "sounding" }, { type: "time", now: STILL_MS * 3 }]).said).toEqual([])
})

test("still nothing at eight seconds says one more word, then quiet", () => {
  const { said, state } = run([
    { type: "asked", now: 0 },
    { type: "time", now: FIRST_MS },
    { type: "time", now: STILL_MS },
    { type: "time", now: STILL_MS * 10 },
  ])

  expect(said).toEqual(["mmhm", "still"])
  expect(state.status === "waiting" && state.said).toBe(MOST)
  expect(state.status === "waiting" && state.dueAt).toBeUndefined()
})

test("the same filler is not said twice in a row", () => {
  const { said } = run([
    { type: "asked", now: 0 },
    { type: "time", now: FIRST_MS },
    { type: "answered" },
    { type: "asked", now: 10_000 },
    { type: "time", now: 10_000 + FIRST_MS },
    { type: "answered" },
    { type: "asked", now: 20_000 },
    { type: "time", now: 20_000 + FIRST_MS },
  ])

  expect(said).toEqual(["mmhm", "second", "see"])
})

test("a question asked again restarts the clock and keeps the turn of the words", () => {
  const { said, state } = run([
    { type: "asked", now: 0 },
    { type: "time", now: FIRST_MS },
    { type: "asked", now: 2_000 },
    { type: "time", now: 2_000 + FIRST_MS - 1 },
    { type: "time", now: 2_000 + FIRST_MS },
  ])

  expect(said).toEqual(["mmhm", "second"])
  expect(state.status === "waiting" && state.askedAt).toBe(2_000)
})

test("the person speaking holds the word back until they are quiet", () => {
  const { said } = run([
    { type: "asked", now: 0 },
    { type: "time", now: 1_000 },
    { type: "person.spoke", now: 1_000 },
    { type: "time", now: 1_000 + QUIET_MS - 1 },
    { type: "time", now: 1_000 + QUIET_MS },
  ])

  expect(said).toEqual(["mmhm"])
})

test("a first look this late says only the second word", () => {
  const { said, state } = run([
    { type: "asked", now: 0 },
    { type: "time", now: STILL_MS + 500 },
  ])

  expect(said).toEqual(["still"])
  expect(state.status === "waiting" && state.said).toBe(MOST)
})

test("a talk that closed, or a chat waiting for the person's yes, says nothing more", () => {
  // The driver sends `closed` for both: the talk ended, or the chat waits for a yes and has nothing to say yet.
  expect(run([{ type: "asked", now: 0 }, { type: "closed" }, { type: "time", now: FIRST_MS }]).said).toEqual([])
  expect(run([{ type: "closed" }, { type: "time", now: FIRST_MS }]).state).toBe(INITIAL_SOON_STATE)
})
