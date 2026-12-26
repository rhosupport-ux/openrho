import { expect, jest, test } from "bun:test"
import { Ring } from "@openrho/schema/ring"
import { canPlace, canTalk, dial, dialled, pickUp, ring, STARTING, taken, talkTo, WAIT, takeRing } from "./dial"

// The side bar's phone button and the message box are apart: a press waits until a box takes it, once.
test("a press waits until one message box takes it", () => {
  expect(dialled()).toBeUndefined()
  dial()
  expect(dialled()).toBeDefined()
  expect(taken()).toBe(true)
  expect(taken()).toBe(false)
  expect(dialled()).toBeUndefined()
})

// Talking is the desktop app's: a browser has no phone button, and answering there must not promise a voice.
test("only a desktop app with ears and a voice can talk", () => {
  const ears = { dictation: {}, voice: {} }
  expect(canTalk({ platform: "desktop", ...ears })).toBe(true)
  expect(canTalk({ platform: "web", ...ears })).toBe(false)
  expect(canTalk({ platform: "desktop", voice: {} })).toBe(false)
  expect(pickUp(true)).toBe(Ring.ANSWERED)
  expect(pickUp(false)).toBe(Ring.OPENED)
})

// With no model, or no box coming, a press must not stay armed: it would open the microphone on a later day.
test("a press nobody takes ends by itself and says so", () => {
  jest.useFakeTimers()
  let gaveUp = 0
  dial(() => gaveUp++)
  jest.advanceTimersByTime(WAIT)
  expect(dialled()).toBeUndefined()
  expect(taken()).toBe(false)
  expect(gaveUp).toBe(1)
  // Taken in time: nothing is said later.
  dial(() => gaveUp++)
  expect(taken()).toBe(true)
  jest.advanceTimersByTime(WAIT)
  expect(gaveUp).toBe(1)
  jest.useRealTimers()
})

// Answer opens the caller's chat: the talk must start there, not in whatever chat was still on screen.
test("an answered ring is taken only by the caller's own chat", () => {
  talkTo("ses_caller")
  expect(taken("ses_other")).toBe(false)
  expect(taken(undefined)).toBe(false)
  expect(taken("ses_caller")).toBe(true)
  expect(taken("ses_caller")).toBe(false)
})

test("an answered ring is known once, to the talk that takes it, and not days later", () => {
  jest.useFakeTimers()
  talkTo("ses_caller")
  expect(takeRing("ses_other")).toBe(false)
  expect(takeRing("ses_caller")).toBe(true)
  expect(takeRing("ses_caller")).toBe(false)
  talkTo("ses_caller")
  jest.advanceTimersByTime(10 * 60_000)
  expect(takeRing("ses_caller")).toBe(false)
  jest.useRealTimers()
})

// The orb's "Call Rho" can start the app: a box may be far off, and its model farther still.
test("a call asked for while the app starts waits for it, and still ends", () => {
  jest.useFakeTimers()
  let gaveUp = 0
  let opened = 0
  ring(
    () => opened++,
    () => gaveUp++,
    STARTING,
  )
  expect(opened).toBe(1)
  jest.advanceTimersByTime(WAIT * 3)
  expect(dialled()).toBeDefined()
  jest.advanceTimersByTime(STARTING)
  expect(dialled()).toBeUndefined()
  expect(gaveUp).toBe(1)
  jest.useRealTimers()
})

test("a box places a call only with a chat to call in, or a model to start one with", () => {
  expect(canPlace({ models: 0, chat: {}, model: {} })).toBe(false)
  // The list comes before the pick: a call taken then would start no chat and say nothing.
  expect(canPlace({ models: 3, chat: undefined, model: undefined })).toBe(false)
  expect(canPlace({ models: 3, chat: {}, model: undefined })).toBe(true)
  expect(canPlace({ models: 3, chat: undefined, model: {} })).toBe(true)
})
