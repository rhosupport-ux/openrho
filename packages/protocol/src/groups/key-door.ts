import { KeyDoor } from "@openrho/schema/key-door"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError } from "../errors.js"

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.keyDoor.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/**
 * How a phone adds or picks an API key on this computer without the relay between them reading or swapping it
 * (core/rho/key-door.ts). No route gives a key back. A phone may call `start`, `offer`, `lock` and `send`; the rest is
 * for the computer itself.
 */
export const KeyDoorGroup = HttpApiGroup.make("server.keyDoor")
  .add(
    HttpApiEndpoint.get("keyDoor.state", "/api/experimental/key-door", {
      success: KeyDoor.State,
      error: ForbiddenError,
    }).annotateMerge(
      about("state", "Read the key door", "Whether it is open, and the phone that waits for its digits."),
    ),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.open", "/api/experimental/key-door/open", {
      success: KeyDoor.State,
      error: ForbiddenError,
    }).annotateMerge(
      about(
        "open",
        "Open the key door",
        "Lets one phone in: by the QR code in `link` for two minutes, or by six digits for five.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.close", "/api/experimental/key-door/close", {
      success: HttpApiSchema.NoContent,
      error: ForbiddenError,
    }).annotateMerge(about("close", "Close the key door", "No phone can be let in until it is opened again.")),
  )
  .add(
    HttpApiEndpoint.delete("keyDoor.remove", "/api/experimental/key-door/phone/:phoneID", {
      params: { phoneID: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u)) },
      success: HttpApiSchema.NoContent,
      error: ForbiddenError,
    }).annotateMerge(about("remove", "Take a phone's right away", "It can add no more keys and gets no more notifications from this computer; the keys it added stay.")),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.type", "/api/experimental/key-door/type", {
      payload: Schema.Struct({ digits: Schema.String }),
      success: KeyDoor.Typed,
      error: ForbiddenError,
    }).annotateMerge(
      about(
        "type",
        "Type the phone's digits",
        "The right six digits let the phone in, and give four digits to type on the phone; the third wrong try closes the door.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.start", "/api/experimental/key-door/start", {
      success: Schema.Struct({ commitment: Schema.String }),
      error: ForbiddenError,
    }).annotateMerge(about("start", "Start letting a phone in", "Binds the computer to its key and random value.")),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.offer", "/api/experimental/key-door/offer", {
      payload: KeyDoor.Hello,
      success: KeyDoor.Reveal,
      error: ForbiddenError,
    }).annotateMerge(
      about(
        "offer",
        "Offer the phone's key",
        "Taken once per opening; the answer holds the computer's. With the proof of a scanned QR code the phone is let in at once.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("keyDoor.lock", "/api/experimental/key-door/lock", {
      success: KeyDoor.Lock,
      error: ForbiddenError,
    }).annotateMerge(
      about("lock", "Read what to seal to", "The computer's public key, this run's value and its clock."),
    ),
  )
  .add(
    HttpApiEndpoint.post("keyDoor.send", "/api/experimental/key-door/send", {
      payload: KeyDoor.Box,
      success: HttpApiSchema.NoContent,
      error: [ForbiddenError, InvalidRequestError],
    }).annotateMerge(about("send", "Add or pick a key", "A sealed request from a phone that was let in, taken once.")),
  )
  .annotateMerge(OpenApi.annotations({ title: "key door", description: "Keys from a phone, sealed to this computer." }))
