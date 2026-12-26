export * as KeyDoor from "./key-door.js"

import { Schema } from "effect"

const Bytes32 = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u))

/** A request a let-in phone sealed to the computer (core/rho/key-door.ts). Only `data` is secret; the rest is bound to it. */
export interface Box extends Schema.Schema.Type<typeof Box> {}
export const Box = Schema.Struct({
  phoneKey: Bytes32,
  door: Bytes32,
  at: Schema.Number,
  action: Schema.Literals(["add", "pick", "ask"]),
  provider: Schema.Literals(["openai", "google", ""]),
  enc: Bytes32,
  data: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,8192}$/u)),
}).annotate({ identifier: "KeyDoor.Box" })

export interface Hello extends Schema.Schema.Type<typeof Hello> {}
export const Hello = Schema.Struct({
  phoneKey: Bytes32,
  phoneNonce: Bytes32,
  name: Schema.String,
  // From a phone that scanned the computer's QR code; without it the person types digits.
  proof: Schema.optional(Bytes32),
}).annotate({ identifier: "KeyDoor.Hello" })

export interface Reveal extends Schema.Schema.Type<typeof Reveal> {}
export const Reveal = Schema.Struct({
  computerKey: Schema.String,
  computerNonce: Schema.String,
  // The computer's own proof, for a phone that scanned: it is let in.
  proof: Schema.optional(Schema.String),
}).annotate({ identifier: "KeyDoor.Reveal" })

export interface Lock extends Schema.Schema.Type<typeof Lock> {}
export const Lock = Schema.Struct({ computerKey: Schema.String, door: Schema.String, at: Schema.Number }).annotate({
  identifier: "KeyDoor.Lock",
})

export interface State extends Schema.Schema.Type<typeof State> {}
export const State = Schema.Struct({
  open: Schema.Boolean,
  // Absent while it is closed.
  until: Schema.optional(Schema.Number),
  left: Schema.optional(Schema.Int),
  // The phone that shows its digits now.
  phone: Schema.optional(Schema.String),
  // To show as a QR code, for the phone's own scanner. Works once; absent when its two minutes are over.
  link: Schema.optional(Schema.String),
  // While closed: the phone that was let in within the last five minutes, and whether it has made a sealed request yet:
  // only then does the phone know this computer too.
  added: Schema.optional(Schema.String),
  done: Schema.optional(Schema.Boolean),
  // Every phone that may add keys; `id` is its public key.
  phones: Schema.Array(Schema.Struct({ id: Bytes32, name: Schema.String, added: Schema.Number })),
}).annotate({ identifier: "KeyDoor.State" })

export interface Typed extends Schema.Schema.Type<typeof Typed> {}
export const Typed = Schema.Struct({
  result: Schema.Literals(["allowed", "wrong", "over"]),
  name: Schema.optional(Schema.String),
  // With "allowed": four digits to show, which the person types on the phone.
  answer: Schema.optional(Schema.String),
  left: Schema.optional(Schema.Int),
}).annotate({ identifier: "KeyDoor.Typed" })
