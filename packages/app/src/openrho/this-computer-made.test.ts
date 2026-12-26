/* oxlint-disable anti-slop/no-unsafe-dictionary-type, anti-slop/require-safety-comment-for-type-assertion, anti-slop/no-chained-type-assertions -- a tool call is a fixture, not untrusted input */
import { expect, test } from "bun:test"
import type { SessionMessageAssistantTool, SessionMessageInfo } from "@openrho/client/promise"
import { resolveTemplate } from "@openrho/ui/context/i18n"
import { dict } from "@/runtime/i18n/en"
import {
  ANSWER_KEY,
  answered,
  canLet,
  needsCredit,
  needsSignIn,
  thisComputerMade,
  verdictText,
  ways,
  type ThisComputerMade,
} from "./this-computer-made"

const call = (name: string, metadata: Record<string, unknown>) =>
  ({
    type: "tool",
    id: "call",
    name,
    state: { status: "completed", input: {}, content: [], metadata },
    time: { created: 5 },
  }) as unknown as SessionMessageAssistantTool

const t = (key: keyof typeof dict, params?: Record<string, string | number | boolean>) =>
  resolveTemplate(dict[key]!, params)

const made = (input: Partial<ThisComputerMade> = {}): ThisComputerMade => ({
  sessionID: "ses_lab",
  verdict: "no",
  needsGb: 24,
  hasGb: 16,
  ours: { state: "ready", priceUsd: 0.4 },
  creditUsd: 12.4,
  at: 5,
  ...input,
})

test("a no or tight verdict is a card; one that runs well, or is not known, stays a plain step", () => {
  expect(thisComputerMade(call("this_computer", made()))).toMatchObject({ verdict: "no", at: 5 })
  expect(thisComputerMade(call("this_computer", made({ verdict: "tight" })))?.verdict).toBe("tight")
  expect(thisComputerMade(call("this_computer", made({ verdict: "well" as "no" })))).toBeUndefined()
  expect(thisComputerMade(call("this_computer", made({ verdict: "not_known" as "no" })))).toBeUndefined()
  expect(thisComputerMade(call("read", made()))).toBeUndefined()
  expect(thisComputerMade(call("this_computer", { sessionID: "ses_lab" }))).toBeUndefined()
})

test("the card says why, in plain words", () => {
  expect(verdictText(t, made())).toBe(
    "This computer is too weak for that: it needs about 24 GB of memory, yours has 16.",
  )
  expect(verdictText(t, made({ graphics: true, hasGb: 8 }))).toBe(
    "This computer is too weak for that: it needs a graphics card with about 24 GB of memory, yours has 8.",
  )
  expect(verdictText(t, made({ verdict: "tight", needsGb: 20 }))).toBe(
    "It may run here, but slowly: it runs well from about 20 GB of memory, yours has 16.",
  )
})

test("RHOBEAR's price and what is left", () => {
  expect(ways(t, made())).toEqual(["RHOBEAR can do it for up to $0.40. You have $12.40 left."])
  expect(ways(t, made({ ours: { state: "ready" } }))).toEqual([
    "RHOBEAR can do it. The price is not known. You have $12.40 left.",
  ])
  expect(ways(t, made({ creditUsd: 0 }))).toEqual(["RHOBEAR can do it for up to $0.40. You have no credit left."])
  expect(ways(t, made({ creditUsd: undefined }))).toEqual(["RHOBEAR can do it for up to $0.40."])
  expect(ways(t, made({ ours: { state: "signed_out" } }))).toEqual(["RHOBEAR can do it once you have signed in."])
  expect(ways(t, made({ ours: { state: "models" } }))).toEqual([
    "RHOBEAR runs large models for you: pick one in the model list.",
  ])
  expect(ways(t, made({ ours: { state: "no_tool" } }))).toEqual([])
})

test("their own key comes before ours", () => {
  expect(ways(t, made({ ownModel: { name: "Imagen" } }))[0]).toBe("Imagen can do it with your own key.")
})

test("each button writes its answer into the chat, and nothing else", () => {
  expect(t(ANSWER_KEY.let)).toBe("Let RHOBEAR do it.")
  expect(t(ANSWER_KEY.try)).toBe("Try it here anyway.")
  expect(t(ANSWER_KEY.leave)).toBe("Leave it.")
})

test("the buttons that show follow the account", () => {
  expect(canLet(made())).toBe(true)
  expect(canLet(made({ creditUsd: 0 }))).toBe(false)
  expect(canLet(made({ creditUsd: undefined }))).toBe(true)
  expect(canLet(made({ ours: { state: "models" } }))).toBe(false)
  expect(needsCredit(made({ creditUsd: 0 }))).toBe(true)
  expect(needsCredit(made())).toBe(false)
  expect(needsSignIn(made({ ours: { state: "signed_out" } }))).toBe(true)
})

test("a free tool is let without credit, and never asks for some", () => {
  const free = made({ ours: { state: "ready", priceUsd: 0 }, creditUsd: 0 })
  expect(canLet(free)).toBe(true)
  expect(needsCredit(free)).toBe(false)
  expect(ways(t, free)).toEqual(["RHOBEAR can do it for up to $0.00."])
})

test("once the person has written something after it, the question is over", () => {
  const user = (created: number) => ({ type: "user", time: { created } }) as unknown as SessionMessageInfo
  expect(answered(made(), [user(1)])).toBe(false)
  expect(answered(made(), [user(1), user(9)])).toBe(true)

  const slow = { ...call("this_computer", made()), time: { created: 5, completed: 100 } }
  expect(answered(thisComputerMade(slow)!, [user(50)])).toBe(false)
  expect(answered(thisComputerMade(slow)!, [user(101)])).toBe(true)
})

test("a card waits for the script that made it, so a steer written while it ran is not its answer", () => {
  const user = (created: number) => ({ type: "user", time: { created } }) as unknown as SessionMessageInfo

  const flattened = (time: { created: number; completed?: number }) => ({
    ...call("this_computer", { ...made(), fromExecute: true, sourceCallID: "call_exec" }),
    time,
  })

  // A call flattened out of a running script carries the script's time, which has no end yet: no card, so no question.
  expect(thisComputerMade(flattened({ created: 5 }))).toBeUndefined()

  // Once the script ends, the card is there with the script's end as its time; a steer from while it ran is no answer.
  const done = thisComputerMade(flattened({ created: 5, completed: 100 }))!
  expect(done.at).toBe(100)
  expect(answered(done, [user(50)])).toBe(false)
  expect(answered(done, [user(101)])).toBe(true)
})
