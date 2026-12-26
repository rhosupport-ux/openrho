import type { Fetch } from "../src/rho/device"
import { expect, test } from "bun:test"
import { CloudRefusal } from "../src/rho/account"
import { ownedNow, startCheckout } from "../src/rho/buy"

const CLOUD = "https://cloud.example.test"
const SESSION = "synthetic-session"

function cloud(answers: Record<string, unknown>) {
  const calls: { path: string; body?: unknown; auth: string | null }[] = []
  const send: Fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") })
    const answer = answers[`${init?.method ?? "GET"} ${path}`]
    return answer === undefined ? new Response("", { status: 404 }) : Response.json(answer)
  }
  return { send, calls }
}

/** A cloud that answers every request with one refusal, and keeps what it was asked. */
function refusing(status: number, code: string) {
  const calls: { path: string; body?: unknown }[] = []
  const send: Fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return Response.json({ error: code }, { status })
  }
  return { send, calls }
}

const STRIPE = "https://checkout.stripe.com/c/pay/cs_1"

test("credit, plans and DriveRho ask Stripe directly with the app's own session and come back to the app", async () => {
  const { send, calls } = cloud({
    "POST /v1/inference/checkout": { url: STRIPE },
    "POST /v1/plans/checkout": { url: STRIPE },
    "POST /v1/driverho/pro/checkout": { url: STRIPE },
  })
  expect(await startCheckout(CLOUD, SESSION, { item: "credit", amount: 25 }, send)).toEqual({ url: STRIPE })
  await startCheckout(CLOUD, SESSION, { item: "tokens_pro" }, send)
  await startCheckout(CLOUD, SESSION, { item: "computer_month" }, send)
  expect(calls.map((call) => [call.path, call.body])).toEqual([
    ["/v1/inference/checkout", { pack: "api_custom_25", returnTo: "openrho" }],
    ["/v1/plans/checkout", { plan: "tokens_pro", returnTo: "openrho" }],
    ["/v1/driverho/pro/checkout", { plan: "computer_month", returnTo: "openrho" }],
  ])
  expect(calls.every((call) => call.auth === `Bearer ${SESSION}`)).toBe(true)
})

test("credit with no amount asks for the pack Stripe prices itself", async () => {
  const { send, calls } = cloud({ "POST /v1/inference/checkout": { url: STRIPE } })
  expect(await startCheckout(CLOUD, SESSION, { item: "credit" }, send)).toEqual({ url: STRIPE })
  expect(calls.map((call) => call.body)).toEqual([{ pack: "api_open", returnTo: "openrho" }])
})

test("a cloud without the open pack answers with the app's own amount field, one request only", async () => {
  for (const [status, code] of [
    [400, "unknown_pack"],
    [503, "web_checkout_unavailable"],
  ] as const) {
    const { send, calls } = refusing(status, code)
    expect(await startCheckout(CLOUD, SESSION, { item: "credit" }, send)).toEqual({ field: true })
    expect(calls.map((call) => call.body)).toEqual([{ pack: "api_open", returnTo: "openrho" }])
  }
})

test("the same refusal of an amount is a failure, not the field", async () => {
  for (const [status, code] of [
    [400, "unknown_pack"],
    [503, "web_checkout_unavailable"],
  ] as const) {
    const { send, calls } = refusing(status, code)
    await expect(startCheckout(CLOUD, SESSION, { item: "credit", amount: 25 }, send)).rejects.toThrow()
    expect(calls.map((call) => call.body)).toEqual([{ pack: "api_custom_25", returnTo: "openrho" }])
  }
})

test("a refusal that is not about the open pack, or a session the cloud no longer knows, stays a failure", async () => {
  for (const [status, code] of [
    [400, "bad_pack"],
    [503, "web_checkout_down"],
    [401, "unauthorized"],
  ] as const) {
    const { send } = refusing(status, code)
    const error = await startCheckout(CLOUD, SESSION, { item: "credit" }, send).catch((error) => error)
    expect(error).toBeInstanceOf(CloudRefusal)
    expect(error).toMatchObject({ status })
  }
})

test("DeskRho and ShapeRho go through the one cart", async () => {
  const { send, calls } = cloud({
    "GET /v1/cart": { items: [] },
    "POST /v1/cart/items": { items: [] },
    "POST /v1/cart/checkout": { order: "o1", url: STRIPE },
  })
  expect(await startCheckout(CLOUD, SESSION, { item: "herald_plus" }, send)).toEqual({ url: STRIPE })
  await startCheckout(CLOUD, SESSION, { item: "forge_plus" }, send)
  expect(calls.filter((call) => call.body).map((call) => call.body)).toEqual([
    { product: "herald", plan: "herald_plus" },
    { returnTo: "/buy/done" },
    { product: "forge", plan: "forge_plus" },
    { returnTo: "/buy/done" },
  ])
})

test("what already waits in the cart is shown before it is charged along with the package", async () => {
  const { send, calls } = cloud({
    "GET /v1/cart": { items: [{ product: "credit", name: "API credit" }, { product: "herald", name: "DeskRho Line" }] },
    "POST /v1/cart/items": { items: [] },
    "POST /v1/cart/checkout": { order: "o1", url: STRIPE },
  })
  expect(await startCheckout(CLOUD, SESSION, { item: "herald" }, send)).toEqual({ cart: ["API credit"] })
  expect(calls.map((call) => call.path)).toEqual(["/v1/cart"])
  expect(await startCheckout(CLOUD, SESSION, { item: "herald", withCart: true }, send)).toEqual({ url: STRIPE })
})

test("only a Stripe address is ever handed to the app to open", async () => {
  for (const url of ["http://checkout.stripe.com/x", "https://evil.example/pay", "https://checkout.stripe.com.evil.example/x", "file:///etc/passwd", 7]) {
    const { send } = cloud({ "POST /v1/inference/checkout": { url } })
    await expect(startCheckout(CLOUD, SESSION, { item: "credit", amount: 10 }, send)).rejects.toThrow()
  }
})

test("what the account holds rises when the payment lands", async () => {
  const { send } = cloud({
    "GET /v1/inference/credit": { balanceUsd: 12.5 },
    "GET /v1/plans/status": { active: true, plan: "tokens_pro" },
    "GET /v1/driverho/pro/status": { active: true },
    "GET /v1/callrho/status": { active: false },
  })
  expect(await ownedNow(CLOUD, SESSION, "credit", send)).toBe(12.5)
  expect(await ownedNow(CLOUD, SESSION, "tokens_pro", send)).toBe(1)
  expect(await ownedNow(CLOUD, SESSION, "tokens_max", send)).toBe(0)
  expect(await ownedNow(CLOUD, SESSION, "computer_month", send)).toBe(1)
  expect(await ownedNow(CLOUD, SESSION, "herald", send)).toBe(0)
})
