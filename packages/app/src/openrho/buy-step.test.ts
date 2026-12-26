import { expect, test } from "bun:test"
import { nextStep, type Step } from "./buy-step"

const STRIPE = "https://checkout.stripe.com/c/pay/cs_1"

test("a press starts one checkout, and a press while one starts starts nothing", () => {
  const starting = nextStep({ at: "choose" }, { at: "press" })

  expect(starting).toEqual({ at: "starting" })
  expect(nextStep(starting, { at: "press", amount: 25 })).toBe(starting)
})

test("a press while the payment page is open starts nothing", () => {
  const paying: Step = { at: "paying", url: STRIPE }

  expect(nextStep(paying, { at: "press" })).toBe(paying)
})

test("the open pack's answer opens Stripe's page and waits for the payment", () => {
  expect(nextStep({ at: "starting" }, { at: "checkout", url: STRIPE })).toEqual({ at: "paying", url: STRIPE })
})

test("a cloud without the open pack shows the app's own amount field, and a new amount starts again", () => {
  const field = nextStep({ at: "starting" }, { at: "checkout", field: true })

  expect(field).toEqual({ at: "field" })
  expect(nextStep(field, { at: "press", amount: 40 })).toEqual({ at: "starting", amount: 40 })
})

test("a session the cloud no longer knows asks to sign in", () => {
  expect(nextStep({ at: "starting" }, { at: "refused", status: 401 })).toEqual({ at: "signedOut" })
  expect(nextStep({ at: "starting" }, { at: "signedOut" })).toEqual({ at: "signedOut" })
})

test("a refused amount, any other refusal and an answer that cannot be read are failures", () => {
  for (const event of [
    { at: "refused", status: 400 },
    { at: "refused", status: 500 },
    { at: "refused", status: 503 },
    { at: "broken" },
    { at: "checkout" },
  ] as const)
    expect(nextStep({ at: "starting", amount: 25 }, event)).toEqual({ at: "failed" })
})

test("what already waits in the cart is shown before it is charged, with the amount kept", () => {
  expect(nextStep({ at: "starting", amount: 15 }, { at: "checkout", cart: ["API credit"] })).toEqual({
    at: "cart",
    lines: ["API credit"],
    amount: 15,
  })
})

test("paying for everything in the cart starts one checkout with the amount and the cart", () => {
  const cart: Step = { at: "cart", lines: ["API credit"], amount: 15 }

  expect(nextStep(cart, { at: "press" })).toEqual({ at: "starting", amount: 15, withCart: true })
})

test("signed out starts nothing", () => {
  const out: Step = { at: "signedOut" }

  expect(nextStep(out, { at: "press" })).toBe(out)
})
