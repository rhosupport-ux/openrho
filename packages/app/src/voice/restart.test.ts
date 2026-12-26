import { expect, test } from "bun:test"
import { Model } from "@openrho/schema/model"
import { nextLine, startedWith } from "./restart"

const house = (id: string) => ({ type: "house" as const, model: Model.Ref.parse(id), tools: "full" as const })

test("no call, or nothing that counts from the next one, asks for no restart", () => {
  expect(nextLine({ started: undefined, house: house("a/one"), whole: "w", working: false })).toBeUndefined()

  for (const line of [{ type: "session" as const }, house("a/one"), { type: "realtime" as const, model: "w" }]) {
    const whole = line.type === "realtime" ? "w" : undefined

    expect(nextLine({ started: startedWith(line, whole), house: house("a/one"), whole, working: false })).toBeUndefined()
  }
})

// A talk in a chat is answered by the chat's own model: picking another answering model changes nothing in it.
test("a call with Rho restarts for another answering model, a chat's talk does not", () => {
  const picked = house("a/two")
  const call = startedWith(house("a/one"), undefined)

  expect(nextLine({ started: call, house: picked, whole: undefined, working: false })).toEqual(picked)
  expect(
    nextLine({ started: startedWith({ type: "session" }, undefined), house: picked, whole: undefined, working: false }),
  ).toBeUndefined()
})

test("another voice model, or none any more, restarts into what a new call would be", () => {
  const talk = startedWith({ type: "session" }, undefined)
  const spoken = startedWith({ type: "realtime", model: "w" }, "w")

  expect(nextLine({ started: talk, house: undefined, whole: "w", working: false })).toEqual({
    type: "realtime",
    model: "w",
  })
  expect(nextLine({ started: spoken, house: undefined, whole: undefined, working: false })).toEqual({
    type: "session",
  })
  // Switching the voice model off takes hold also beside a chat that works.
  expect(nextLine({ started: spoken, house: undefined, whole: undefined, working: true })).toEqual({ type: "session" })
  // A call with Rho whose answering model changed stays one, whatever voice model was chosen before it began.
  const rho = startedWith(house("a/one"), "w")

  expect(nextLine({ started: rho, house: house("a/two"), whole: "w", working: false })).toEqual(house("a/two"))
})

// The flag says "restart to use it": beside a chat that works a new call would not use the voice model either.
test("a voice model picked beside a working chat asks for no restart until the chat is done", () => {
  const talk = startedWith({ type: "session" }, undefined)
  const spoken = startedWith({ type: "realtime", model: "w" }, "w")

  expect(nextLine({ started: talk, house: undefined, whole: "w", working: true })).toBeUndefined()
  expect(nextLine({ started: spoken, house: undefined, whole: "x", working: true })).toBeUndefined()
  expect(nextLine({ started: talk, house: undefined, whole: "w", working: false })).toEqual({
    type: "realtime",
    model: "w",
  })
  // One begun beside a working chat already runs without it: switching it off changes nothing.
  const beside = startedWith({ type: "session" }, "w")

  expect(nextLine({ started: beside, house: undefined, whole: undefined, working: false })).toBeUndefined()
})

// The phone button always places a call with Rho, whatever voice model is chosen: a restart does the same.
test("a voice model is nothing to a call with Rho", () => {
  const rho = startedWith(house("a/one"), undefined)

  expect(nextLine({ started: rho, house: house("a/one"), whole: "w", working: false })).toBeUndefined()
  expect(
    nextLine({ started: startedWith(house("a/one"), "w"), house: house("a/one"), whole: undefined, working: false }),
  ).toBeUndefined()
})
