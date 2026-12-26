/**
 * Buying from inside the app, with the account session core already holds: the Cloud answers with a Stripe address and
 * the app opens it. No second sign-in, and no token in any address.
 */
import { CloudRefusal, request } from "./account"
import type { Fetch } from "./device"

// Sold through a direct checkout: it takes `returnTo: "openrho"` and Stripe ends on the page that leads back here.
const DIRECT = {
  tokens_lite: { checkout: "/v1/plans/checkout", status: "/v1/plans/status" },
  tokens_pro: { checkout: "/v1/plans/checkout", status: "/v1/plans/status" },
  tokens_max: { checkout: "/v1/plans/checkout", status: "/v1/plans/status" },
  computer_month: { checkout: "/v1/driverho/pro/checkout", status: "/v1/driverho/pro/status" },
} as const
// Sold through the one cart only (DeskRho, ShapeRho): their direct checkout refuses on purpose.
const CART = {
  herald: { product: "herald", status: "/v1/callrho/status" },
  herald_plus: { product: "herald", status: "/v1/callrho/status" },
  herald_pro: { product: "herald", status: "/v1/callrho/status" },
  forge_plus: { product: "forge", status: "/v1/shaperho/status" },
  forge_pro: { product: "forge", status: "/v1/shaperho/status" },
} as const

export const BUY_ITEMS = [
  "credit",
  ...(Object.keys(DIRECT) as (keyof typeof DIRECT)[]),
  ...(Object.keys(CART) as (keyof typeof CART)[]),
] as const
export type BuyItem = "credit" | keyof typeof DIRECT | keyof typeof CART
export type Order = { item: BuyItem; amount?: number; withCart?: boolean }
/**
 * Where to pay, what else is waiting in the cart and would be charged too, or that the cloud will not sell the open
 * pack: then the window asks for a whole-dollar amount in its own field.
 */
export type Checkout = { url?: string; cart?: string[]; field?: boolean }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {}

/** The app opens whatever this returns, so only Stripe's own checkout gets through. */
export function stripe(result: unknown): { url: string } {
  const url = record(result).url
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).origin !== "https://checkout.stripe.com") {
    throw new Error("Invalid checkout response")
  }
  return { url }
}

export async function startCheckout(
  cloud: string,
  session: string,
  order: Order,
  send: Fetch = fetch,
): Promise<Checkout> {
  const { item } = order
  if (item === "credit") {
    // No amount: Stripe's own page asks for it, from $10 to $1,000. An amount: the cloud's pack for that amount.
    const pack = order.amount === undefined ? "api_open" : `api_custom_${order.amount}`
    try {
      return stripe(await request(cloud, session, "/v1/inference/checkout", send, { pack, returnTo: "openrho" }))
    } catch (error) {
      // A cloud without the open pack says so plainly: the window asks for an amount itself instead of failing.
      if (order.amount === undefined && openPackRefused(error)) return { field: true }
      throw error
    }
  }
  if (item in DIRECT) {
    return stripe(
      await request(cloud, session, DIRECT[item as keyof typeof DIRECT].checkout, send, {
        plan: item,
        returnTo: "openrho",
      }),
    )
  }
  const { product } = CART[item as keyof typeof CART]
  const held = record(await request(cloud, session, "/v1/cart", send)).items
  if (!Array.isArray(held)) throw new Error("Invalid cart response")
  const others = held.map(record).filter((line) => line.product !== product)
  if (others.length && !order.withCart) return { cart: others.map((line) => String(line.name ?? line.product)) }
  await request(cloud, session, "/v1/cart/items", send, { product, plan: item })
  return stripe(await request(cloud, session, "/v1/cart/checkout", send, { returnTo: "/buy/done" }))
}

/** The two ways a cloud without the open pack says no: no such pack, or the price at Stripe is not what we sell. */
const openPackRefused = (error: unknown) =>
  error instanceof CloudRefusal &&
  ((error.status === 400 && error.code === "unknown_pack") ||
    (error.status === 503 && error.code === "web_checkout_unavailable"))

/** What the account holds of an item: the credit balance, or 1 once the plan is active. It rises when payment lands. */
export async function ownedNow(cloud: string, session: string, item: BuyItem, send: Fetch = fetch): Promise<number> {
  if (item === "credit") {
    const balance = record(await request(cloud, session, "/v1/inference/credit", send)).balanceUsd
    if (typeof balance !== "number" || !Number.isFinite(balance)) throw new Error("Invalid credit response")
    return balance
  }
  const path = item in DIRECT ? DIRECT[item as keyof typeof DIRECT].status : CART[item as keyof typeof CART].status
  const status = record(await request(cloud, session, path, send))
  // DriveRho has one Pro, bought by the month or the year; every other item is one named plan.
  return status.active === true && (item === "computer_month" || status.plan === item) ? 1 : 0
}
