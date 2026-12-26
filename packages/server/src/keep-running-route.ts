export * as KeepRunningRoute from "./keep-running-route"

import { KeepRunning } from "@openrho/core/keep-running/service"
import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerAuth } from "./auth"
import { authorizedRequest, unauthorizedResponse } from "./middleware/authorization"

const refuse = (status: number, error: string) => HttpServerResponse.jsonUnsafe({ error }, { status })

/**
 * Keep It Running, the server's end: what another computer of the account asks through the relay. Raw routes, because
 * pieces are bytes. The engine checks for itself that this computer is a server, whatever the relay let through. What
 * the window asks is in handlers/rhobear.ts, and not on the relay's list: nobody sends this computer's chats away.
 */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const moves = yield* KeepRunning.Service
    const guarded = <R>(
      request: HttpServerRequest.HttpServerRequest,
      next: Effect.Effect<HttpServerResponse.HttpServerResponse, never, R>,
    ) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(auth)) return refuse(403, "password_required")
        if (!(yield* authorizedRequest(request, auth))) return unauthorizedResponse(request)
        return yield* next
      })
    const params = HttpRouter.params
    const json = (request: HttpServerRequest.HttpServerRequest) =>
      request.json.pipe(Effect.orElseSucceed(() => undefined))

    yield* router.add("PUT", `${KeepRunning.ROUTE}/:move/piece/:sha256`, (request) =>
      guarded(
        request,
        Effect.gen(function* () {
          if (!moves.takesIn()) return refuse(403, "not_a_server")
          const { move, sha256 } = yield* params
          const bytes = yield* request.arrayBuffer.pipe(Effect.orElseSucceed(() => undefined))
          if (!bytes || !(yield* moves.keepPiece(move!, sha256!, new Uint8Array(bytes))))
            return refuse(400, "piece_refused")
          return HttpServerResponse.jsonUnsafe({ ok: true })
        }),
      ),
    )
    yield* router.add("GET", `${KeepRunning.ROUTE}/:move/piece/:sha256`, (request) =>
      guarded(
        request,
        Effect.gen(function* () {
          if (!moves.takesIn()) return refuse(403, "not_a_server")
          const { move, sha256 } = yield* params
          const bytes = yield* moves.readPiece(move!, sha256!)
          return bytes
            ? HttpServerResponse.uint8Array(bytes, { contentType: "application/octet-stream" })
            : refuse(404, "no_piece")
        }),
      ),
    )
    yield* router.add("POST", `${KeepRunning.ROUTE}/:step`, (request) =>
      guarded(
        request,
        Effect.gen(function* () {
          const { step } = yield* params
          const answer = yield* moves.answer(step!, yield* json(request))
          return HttpServerResponse.jsonUnsafe(answer.body, { status: answer.status })
        }),
      ),
    )
  }),
)
