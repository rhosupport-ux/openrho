import { describe, expect, test } from "bun:test"
import { cardCheck, freeLine, type FreeChat, isFreeModel, neverFree, showsCredit, tokenAmount } from "./free-chat-model"

const state: FreeChat = {
  card: "ok",
  used: 250_000,
  limit: 1_000_000,
  resetsAt: "2027-01-01T00:00:00Z",
  models: ["free-model"],
  pays: "free",
  paysOther: null,
}

const line = (change: Partial<FreeChat>, model = "free-model") => freeLine({ state: { ...state, ...change }, model })

describe("the line of free chat", () => {
  test("says what is left, and near the end that new ones come", () => {
    expect(line({})).toEqual({ show: "left", limit: 1_000_000, left: 750_000, soon: false })
    expect(line({ used: 910_000 })).toMatchObject({ left: 90_000, soon: true })
    // A little over the amount is still nothing left, never less.
    expect(line({ used: 1_000_500 })).toMatchObject({ show: "left", left: 0 })
  })

  test("asks for the card, and says when credit pays until then", () => {
    expect(line({ card: "none", pays: null })).toEqual({ show: "card", limit: 1_000_000, paying: false })
    expect(line({ card: "none", pays: "credit" })).toEqual({ show: "card", limit: 1_000_000, paying: true })
  })

  test("says when the month is used up, and who pays then", () => {
    expect(line({ used: 1_000_000, pays: null })).toEqual({ show: "used-up" })
    expect(line({ used: 1_000_000, pays: "credit" })).toEqual({ show: "used-up", by: "credit" })
    expect(line({ used: 1_000_000, pays: "plan" })).toEqual({ show: "used-up", by: "plan" })
  })

  test("says before the first word that another model is paid from credit", () => {
    expect(line({ paysOther: "credit" }, "another")).toEqual({ show: "other", by: "credit" })
    expect(line({ paysOther: "plan" }, "another")).toEqual({ show: "other", by: "plan" })
    expect(line({}, "another")).toEqual({ show: "other" })
  })

  test("is not there for a plan that pays from the first word, a key of one's own, or while the account did not answer", () => {
    expect(line({ pays: "plan" })).toBeUndefined()
    expect(freeLine({ state, model: undefined })).toBeUndefined()
    expect(freeLine({ state: null, model: "free-model" })).toBeUndefined()
    expect(freeLine({ state: undefined, model: "free-model" })).toBeUndefined()
  })
})

test("the list of models marks the free ones while the next message is free", () => {
  expect(isFreeModel(state, "free-model")).toBe(true)
  expect(isFreeModel(state, "another")).toBe(false)
  expect(isFreeModel({ ...state, pays: "credit" }, "free-model")).toBe(false)
  expect(isFreeModel(undefined, "free-model")).toBe(false)
})

test("a model without a free amount is known only once the account answered", () => {
  expect(neverFree(state, "another")).toBe(true)
  expect(neverFree(state, "free-model")).toBe(false)
  // Its card is not checked yet, and the chat still starts on it: that is where the card is asked for.
  expect(neverFree({ ...state, card: "none", pays: null }, "free-model")).toBe(false)
  expect(neverFree(undefined, "another")).toBe(false)
})

describe("the card check", () => {
  test("coming back without a checked card is said, only after the page was open", () => {
    expect(cardCheck("open", "returned")).toBe("back")
    expect(cardCheck("none", "returned")).toBe("none")
    expect(cardCheck("opening", "returned")).toBe("opening")
  })

  test("a second press while the page opens does nothing, and can be tried again after a failure", () => {
    expect(cardCheck("opening", "pressed")).toBe("opening")
    expect(cardCheck("opening", "refused")).toBe("failed")
    expect(cardCheck("failed", "pressed")).toBe("opening")
    expect(cardCheck("back", "pressed")).toBe("opening")
    expect(cardCheck("back", "checked")).toBe("none")
    // The server says why no card helps here, and the button must not turn for ever.
    expect(cardCheck("opening", "told")).toBe("told")
    expect(cardCheck("told", "pressed")).toBe("opening")
  })
})

describe("which meter is on screen", () => {
  const free: FreeChat = {
    card: "ok",
    limit: 5_000_000,
    used: 0,
    resetsAt: "2027-01-01T00:00:00Z",
    models: ["free"],
    pays: "free",
    paysOther: null,
  }

  test("Code always shows the credit or the plan", () => {
    expect([undefined, null, free].map((state) => showsCredit("code", state))).toEqual([true, true, true])
  })

  test("Chat shows only its own, unless it has none", () => {
    expect(showsCredit("chat", free)).toBe(false)
    expect(showsCredit("chat", { ...free, pays: "credit" })).toBe(false)
    expect(showsCredit("chat", { ...free, pays: "plan" })).toBe(true)
    expect(showsCredit("chat", null)).toBe(true)
    expect(showsCredit("chat", undefined)).toBe(false)
  })

  test("an amount is said the way people say it", () => {
    expect(tokenAmount(4_910_000, "en")).toBe("4.91 million")
  })
})
