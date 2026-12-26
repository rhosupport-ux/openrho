export * as GoRefusal from "./go-refusal.js"

import { Effect, Option, Schema } from "effect"

/** Why a Go subscription refused: none without one, otherwise the access phase that refused. */
export const Reason = Schema.Literals(["none", "upcoming", "lapsed", "paused", "ended"])
export type Reason = typeof Reason.Type

// A field the gateway adds later, or one of the wrong shape, decodes as absent instead of discarding the rest.
function lenient<S extends Schema.Top>(schema: S) {
  return Schema.optionalKey(schema.pipe(Schema.catchDecoding(() => Effect.succeedNone)))
}

const decodeBody = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      metadata: Schema.Struct({
        workspace: lenient(Schema.String),
        reason: lenient(Reason),
        resumesAt: lenient(Schema.String),
        limitName: lenient(Schema.String),
        product: lenient(Schema.String),
      }),
    }),
  ),
)

/** What Upstream Console's Go refusal says in its envelope's top-level `metadata`, from a provider error body. */
export function decode(body: string | undefined) {
  if (body === undefined) return undefined
  const metadata = Option.getOrUndefined(decodeBody(body))?.metadata
  if (metadata === undefined) return undefined
  const resumesAt = metadata.resumesAt === undefined ? Number.NaN : Date.parse(metadata.resumesAt)
  return {
    ...metadata,
    resumesAt: Number.isNaN(resumesAt) ? undefined : resumesAt,
    workspace: metadata.workspace && /^(?:org|wrk)_[\w-]+$/.test(metadata.workspace) ? metadata.workspace : undefined,
  }
}

export type Info = NonNullable<ReturnType<typeof decode>>
