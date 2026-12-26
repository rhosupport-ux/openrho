import { SessionHarness } from "@openrho/core/session/harness/service"
import type { Session } from "@openrho/schema/session"
import { InvalidRequestError, UnknownError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { missingSession } from "./session-error"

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
    live: Effect.fn("HarnessHandler.live")(function* () {
      return yield* harness.live().pipe(
        // The tool's folder stays on this side.
        Effect.map(({ agents, plans }) => ({
          data: {
            agents: agents.map(({ file: _file, folder: _folder, ...agent }) => agent),
            plans,
          },
        })),
        Effect.catch(
          (error) =>
            new UnknownError({
              message: `Failed to read live agents: ${error instanceof Error ? error.message : String(error)}`,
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
    programs: Effect.fn("HarnessHandler.programs")(function* () {
      return yield* harness.programs().pipe(
        Effect.map((programs) => ({ data: { programs } })),
        Effect.catch(
          (error) =>
            new UnknownError({
              message: `Failed to find other programs: ${error instanceof Error ? error.message : String(error)}`,
            }),
        ),
      )
    }),
    handover: Effect.fn("HarnessHandler.handover")(function* (payload: { readonly sessionID: Session.ID }) {
      return yield* harness.handover(payload.sessionID).pipe(
        Effect.catchTag("Session.NotFoundError", missingSession),
        Effect.catchIf(
          (error): error is Error => error instanceof Error && !("_tag" in error),
          (error) => new UnknownError({ message: `Failed to write the hand-over: ${error.message}` }),
        ),
        Effect.map((data) => ({ data })),
      )
    }),
    intake: Effect.fn("HarnessHandler.intake")(function* (payload: {
      readonly on?: boolean
      readonly look?: boolean
    }) {
      return yield* Effect.gen(function* () {
        if (payload.on !== undefined) yield* harness.intake({ on: payload.on })
        const taken = payload.look ? (yield* harness.look()).taken.length : 0
        return { data: { ...(yield* harness.intake()), taken } }
      }).pipe(
        Effect.catch(
          (error) => new UnknownError({ message: `Failed to take in new chats: ${error.message}` }),
        ),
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
