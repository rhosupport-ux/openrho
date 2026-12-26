/**
 * The buying window's steps and the one decision between them, kept out of the window so every answer can be tried
 * without a screen.
 */

/** What the window shows. */
export type Step =
  | { at: "choose" }
  /** One checkout was asked for and has not answered yet. */
  | { at: "starting"; amount?: number; withCart?: boolean }
  /** The cloud does not sell the open pack: the window's own amount field, shown once and with no error words. */
  | { at: "field" }
  | { at: "cart"; lines: string[]; amount?: number }
  | { at: "paying"; url: string }
  | { at: "signedOut" }
  | { at: "failed" }

/** A press to start one, or what the account answered. */
export type BuyEvent =
  | { at: "press"; amount?: number; withCart?: boolean }
  | { at: "signedOut" }
  | { at: "refused"; status: number }
  | { at: "broken" }
  | { at: "checkout"; url?: string; cart?: string[]; field?: boolean }

/**
 * The step after this event. An event that does not apply returns the same step object, so the window writes nothing:
 * a second press while a checkout starts is that same step, and asks for nothing.
 */
export function nextStep(current: Step, event: BuyEvent): Step {
  if (event.at === "press") {
    // One press, one checkout: while one starts, or its page is open, nothing is asked for again.
    if (current.at === "starting" || current.at === "paying" || current.at === "signedOut") return current

    if (current.at === "cart") return starting(current.amount, true)

    return starting(event.amount, event.withCart)
  }

  if (event.at === "signedOut") return { at: "signedOut" }

  // A session the cloud no longer knows asks for a sign-in; every other refusal stays the failure it is today.
  if (event.at === "refused") return event.status === 401 ? { at: "signedOut" } : { at: "failed" }

  if (event.at === "broken") return { at: "failed" }

  if (event.field) return { at: "field" }

  if (event.cart)
    return { at: "cart", lines: [...event.cart], amount: current.at === "starting" ? current.amount : undefined }

  if (event.url) return { at: "paying", url: event.url }

  return { at: "failed" }
}

function starting(amount?: number, withCart?: boolean): Step {
  return { at: "starting", amount, withCart }
}
