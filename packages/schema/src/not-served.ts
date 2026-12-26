export * as NotServed from "./not-served.js"

import { Option, Schema } from "effect"

const CODE = "model_not_available"

/** The model to go on with; `price` only where some of it costs more than the one that was picked. */
export const Other = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  price: Schema.optional(Schema.String),
})

const fields = { message: Schema.NonEmptyString, model: Schema.NonEmptyString, try_model: Schema.NullOr(Other) }

// The answer itself, or the same inside a stream that had already begun.
const decodeBody = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ error: Schema.Literal(CODE), ...fields }),
      Schema.Struct({ error: Schema.Struct({ code: Schema.Literal(CODE), ...fields }) }),
    ]),
  ),
)

/**
 * What RHOBEAR's cloud says when a model somebody picked cannot answer right now: nothing was charged, the owners were
 * told that he wants it, and another model he can go on with. Undefined for every other failure.
 */
export function decode(body: string | undefined) {
  // Most errors are not this one, and a body can be long.
  if (!body?.includes(CODE)) return undefined
  const found = Option.getOrUndefined(decodeBody(body))
  if (!found) return undefined
  const { message, model, try_model } = "message" in found ? found : found.error
  return { message, model, other: try_model ?? undefined }
}

export type Info = NonNullable<ReturnType<typeof decode>>
