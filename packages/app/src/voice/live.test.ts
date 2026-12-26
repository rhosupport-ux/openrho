import { expect, test } from "bun:test"
import { answering, SOON_KEY, TALK_KEY, barging, NEWS } from "./live"

test("a person cuts in on an answer, not on a short word said while it thinks", () => {
  expect([answering(`${TALK_KEY}msg_one`), answering(`${SOON_KEY}mmhm`), answering("msg_one"), answering(undefined)]).toEqual(
    [true, false, false, false],
  )
})

test("only news from another chat is a barge-in; answers and short words are not", () => {
  expect(barging(`${TALK_KEY}${NEWS}3`)).toBe(true)
  expect(barging(`${TALK_KEY}msg_1`)).toBe(false)
  expect(barging(`${SOON_KEY}mmhm`)).toBe(false)
  expect(barging(undefined)).toBe(false)
})
