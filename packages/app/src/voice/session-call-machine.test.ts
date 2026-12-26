import { expect, test } from "bun:test"
import {
  createSessionCallState,
  spokenOrder,
  transitionSessionCall,
  type SessionCallEffect,
  type SessionCallEvent,
} from "./session-call-machine"

function play(...events: SessionCallEvent[]) {
  return events.reduce(
    (before, event) => {
      const next = transitionSessionCall(before.state, event)

      return { state: next.state, effects: [...before.effects, ...next.effects], last: next.effects }
    },
    { state: createSessionCallState(), effects: [] as SessionCallEffect[], last: [] as readonly SessionCallEffect[] },
  )
}

const ask = (words: string, working: boolean): SessionCallEvent => ({
  type: "asked",
  question: { id: words, words },
  working,
})

const q = (words: string) => ({ id: words, words })

const joined = (working: boolean): SessionCallEvent => ({ type: "join", sessionID: "main", working })

test("the wave opens the talk at once and makes no side chat before something is asked", () => {
  expect(play(joined(true)).effects).toEqual([])
  expect(play(joined(false)).effects).toEqual([])
})

test("an idle chat gets the question itself, a working one never does", () => {
  expect(play(joined(false), ask("one", false)).effects).toEqual([
    { type: "main.ask", sessionID: "main", question: q("one") },
  ])
  expect(play(joined(true), ask("one", true)).effects).toEqual([
    { type: "side.make", attempt: 1, sessionID: "main", named: "one" },
  ])
})

test("a talk opened while the chat was idle goes beside as soon as it works, and back when it has ended", () => {
  const beside = play(joined(false), ask("one", false), ask("two", true), {
    type: "side.made",
    attempt: 1,
    sideID: "side",
  })
  expect(beside.effects.slice(1)).toEqual([
    { type: "side.make", attempt: 1, sessionID: "main", named: "two" },
    { type: "side.ask", sideID: "side", questions: [q("two")] },
  ])
  const back = play(
    joined(false),
    ask("two", true),
    { type: "side.made", attempt: 1, sideID: "side" },
    { type: "main.settled", sessionID: "main", outcome: "succeeded" },
    ask("three", false),
  )
  expect(back.effects.slice(2)).toEqual([
    { type: "main.announce", outcome: "succeeded" },
    { type: "main.ask", sessionID: "main", question: q("three") },
  ])
  // The same side chat serves the next time the chat works.
  expect(transitionSessionCall(back.state, ask("four", true)).effects).toEqual([
    { type: "side.ask", sideID: "side", questions: [q("four")] },
  ])
})

test("two questions while the side chat is made go in one after the other, into one side chat", () => {
  const both = play(joined(true), ask("one", true), ask("two", true), {
    type: "side.made",
    attempt: 1,
    sideID: "side",
  })
  expect(both.effects).toEqual([
    { type: "side.make", attempt: 1, sessionID: "main", named: "one" },
    { type: "side.ask", sideID: "side", questions: [q("one"), q("two")] },
  ])
})

test("when no side chat can be made, the questions wait in the main chat, and the next one tries again", () => {
  const failed = play(joined(true), ask("one", true), ask("two", true), { type: "side.failed", attempt: 1 })
  expect(failed.last).toEqual([{ type: "main.wait", sessionID: "main", questions: [q("one"), q("two")] }])
  expect(transitionSessionCall(failed.state, ask("three", true)).effects).toEqual([
    { type: "side.make", attempt: 2, sessionID: "main", named: "three" },
  ])
})

test("the end of the main chat is said once, and only when the talk stood beside it", () => {
  const settled = (outcome: "succeeded" | "failed" | "interrupted", sessionID = "main"): SessionCallEvent => ({
    type: "main.settled",
    sessionID,
    outcome,
  })
  expect(play(joined(true), settled("failed"), settled("failed")).effects).toEqual([
    { type: "main.announce", outcome: "failed" },
  ])
  expect(play(joined(false), settled("succeeded")).effects).toEqual([])
  expect(play(joined(true), settled("succeeded", "other")).effects).toEqual([])
})

test("opening the side chat leaves the talk with the main one", () => {
  const open = play(joined(true), ask("one", true), { type: "side.made", attempt: 1, sideID: "side" })
  const looked = transitionSessionCall(open.state, { type: "followed", sessionID: "side", working: true })
  expect(looked.state).toBe(open.state)
  const ended = transitionSessionCall(looked.state, { type: "main.settled", sessionID: "main", outcome: "succeeded" })
  expect(ended.effects).toEqual([{ type: "main.announce", outcome: "succeeded" }])
  expect(transitionSessionCall(ended.state, ask("two", false)).effects).toEqual([
    { type: "main.ask", sessionID: "main", question: q("two") },
  ])
})

test("another chat on the screen takes the talk along, and a question that was still waiting is not lost", () => {
  const moved = play(joined(true), ask("one", true), { type: "followed", sessionID: "other", working: false })
  expect(moved.last).toEqual([{ type: "main.wait", sessionID: "main", questions: [q("one")] }])
  const late = transitionSessionCall(moved.state, { type: "side.made", attempt: 1, sideID: "side" })
  expect(late.effects).toEqual([])
  expect(transitionSessionCall(late.state, ask("two", false)).effects).toEqual([
    { type: "main.ask", sessionID: "other", question: q("two") },
  ])
  // Back again: the side chat made for it before is still its own.
  const back = transitionSessionCall(late.state, {
    type: "followed",
    sessionID: "main",
    working: true,
    sideID: "side",
  })
  expect(transitionSessionCall(back.state, ask("three", true)).effects).toEqual([
    { type: "side.ask", sideID: "side", questions: [q("three")] },
  ])
})

test("nothing happens after the talk has ended", () => {
  const closed = play(joined(true), ask("one", true), { type: "close" })
  expect(transitionSessionCall(closed.state, { type: "side.made", attempt: 1, sideID: "side" }).effects).toEqual([])
  expect(transitionSessionCall(closed.state, ask("two", true)).effects).toEqual([])
})

test.each([
  "Stop it",
  "Stop it.",
  "please stop it now",
  "Cancel it",
  "Can you stop the main chat",
  "Tell it to stop",
  "Ask the agent to stop",
  "Tell the main one to stop working.",
])("%s: stops the work", (said) => expect(spokenOrder(said)).toEqual({ type: "stop" }))

test.each(["Stop", "stop.", "Stop talking", "Okay, stop"])("%s: only ends the speaking", (said) =>
  expect(spokenOrder(said)).toEqual({ type: "silence" }),
)

test.each([
  ["Tell it to also write the tests", "Also write the tests"],
  ["Please tell the main chat to use blue for the button.", "Use blue for the button."],
  ["Tell it that the price is 12 dollars", "The price is 12 dollars"],
  ["Ask it not to touch the footer", "Not to touch the footer"],
])("%s: waits in the main chat in the person's words", (said, words) =>
  expect(spokenOrder(said)).toEqual({ type: "tell", words }),
)

test.each([
  "When will it stop?",
  "Should it stop?",
  "Stop that",
  "Don't stop it",
  "Do not stop",
  "Why did it stop?",
  "Did you stop it?",
  "What happens if I say stop it?",
  "How is it going?",
  "What did you change?",
  "Write me a short summary of what it did",
  "Run me through the plan",
  "Yes",
  "Do it",
  "Tell me what it did",
  "Páralo",
  "¿Cuándo va a parar?",
  "Wann hört es auf?",
  "いつ止まりますか",
  "Tell her I am late",
])("%s: is for the side chat, and stops nothing", (said) => expect(spokenOrder(said)).toBeUndefined())

// An agent rang and was answered: it still runs (its `call` tool only now returns), and it is who the person talks with.
const rung: SessionCallEvent = { type: "join", sessionID: "main", working: true, called: true }

const ended = (outcome: "succeeded" | "failed"): SessionCallEvent => ({ type: "main.settled", sessionID: "main", outcome })

test("an answered ring's talk gives the person's words to the caller itself, while it still works", () => {
  expect(play(rung, ask("yes", true)).effects).toEqual([{ type: "main.ask", sessionID: "main", question: q("yes") }])
})

test("the end of the run that rang is no news, and from then on a working chat is stood beside again", () => {
  expect(play(rung, ended("succeeded")).effects).toEqual([])
  expect(play(rung, ended("succeeded"), ask("how far", true)).last).toEqual([
    { type: "side.make", attempt: 1, sessionID: "main", named: "how far" },
  ])
  expect(play(rung, ended("failed")).effects).toEqual([{ type: "main.announce", outcome: "failed" }])
})

test("going on to another chat ends the ring's hold on the words", () => {
  const moved: SessionCallEvent = { type: "followed", sessionID: "other", working: true }

  expect(play(rung, moved, ask("and here", true)).last).toEqual([
    { type: "side.make", attempt: 1, sessionID: "other", named: "and here" },
  ])
})

// One busy period has one end, and a waiting message is taken inside it: no end comes between the two.
test("once the caller has taken the person's words, a working chat is stood beside again", () => {
  const taken: SessionCallEvent = { type: "taken", sessionID: "main" }

  expect(play(rung, ask("yes", true), taken, ask("how far", true)).last).toEqual([
    { type: "side.make", attempt: 1, sessionID: "main", named: "how far" },
  ])
})

test("a talk already open in the chat that rang goes to the caller, also while its side chat is being made", () => {
  const called: SessionCallEvent = { type: "called", sessionID: "main" }

  expect(play(joined(true), ask("so far", true), called, ask("yes", true)).last).toEqual([
    { type: "main.ask", sessionID: "main", question: q("yes") },
  ])
})
