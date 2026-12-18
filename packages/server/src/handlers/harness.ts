import { SessionHarness } from "@opencode/core/session/harness/service"
import { InvalidRequestError, UnknownError } from "@opencode/protocol/errors"
import { Effect } from "effect"

/** `harness.*` in the `server.experimental` group: the first-run scan and import of other harnesses' sessions. */
export const makeHarness = Effect.gen(function* () {
  const harness = yield* SessionHarness.Service

  return {
    scan: Effect.fn("HarnessHandler.scan")(function* () {
      return yield* harness.scan().pipe(
        Effect.map((data) => ({ data })),
        Effect.catch(
          (error) =>
            new UnknownError({
              message: `Failed to scan harness sessions: ${error instanceof Error ? error.message : String(error)}`,
            }),
        ),
      )
    }),
    import: Effect.fn("HarnessHandler.import")(function* (payload: { readonly ids?: readonly string[] }) {
      return yield* harness.import(payload.ids === undefined ? {} : { ids: payload.ids }).pipe(
        Effect.catchTag(
          "SessionHarness.UnknownSession",
          (error) =>
            new InvalidRequestError({
              message: `Unknown harness session ids: ${error.ids.join(", ")}`,
              field: "ids",
            }),
        ),
        Effect.catchIf(
          (error): error is Error => error instanceof Error && !("_tag" in error),
          (error) => new UnknownError({ message: `Failed to import harness sessions: ${error.message}` }),
        ),
        Effect.map((report) => ({ data: report })),
      )
    }),
    settleOffer: Effect.fn("HarnessHandler.settleOffer")(function* (payload: {
      readonly outcome: "imported" | "dismissed"
    }) {
      yield* harness.settleOffer({ outcome: payload.outcome }).pipe(
        Effect.catch(
          (error) =>
            new UnknownError({
              message: `Failed to record the import offer: ${error instanceof Error ? error.message : String(error)}`,
            }),
        ),
      )
    }),
  }
})
