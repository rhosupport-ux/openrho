export * as Ring from "./ring.js"

/** A ring is a form whose metadata has this kind, with `who` and `why`. */
export const kind = "ring"

/** The answers a client's buttons send. Anything else in the field is what the person wrote back. */
export const ANSWERED = "I picked up"
export const LATER = "Not now, call me in 10 minutes"
export const OPENED = "I am here. Write what you need."
