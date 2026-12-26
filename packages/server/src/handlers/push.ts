import { Effect, Option } from "effect"
import { HttpServerRequest } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import { PushList } from "@openrho/core/push/list"
import { FROM_AWAY_HEADER } from "@openrho/core/rho/key-door"
import { InvalidRequestError, PushDeviceNotFoundError } from "@openrho/protocol/errors"
import { Session } from "@openrho/core/session"
import type { Push } from "@openrho/schema/push"
import { PairedDevices } from "../paired-devices"

export const makePush = Effect.gen(function* () {
  const list = yield* PushList.Service
  const sessions = yield* Session.Service
  const devices = yield* PairedDevices.Service

  const invalid = (error: PushList.InvalidError) => new InvalidRequestError({ message: error.reason })
  const notFound = (error: PushList.NotFoundError) =>
    new PushDeviceNotFoundError({ deviceID: error.id, message: error.message })
  // A subagent's notifications follow its top-level session's bell, so a bell on the subagent would do nothing.
  const rejectSubagent = Effect.fnUntraced(function* (sessionID: Session.ID) {
    const session = Option.getOrUndefined(yield* sessions.get(sessionID).pipe(Effect.option))
    if (session?.parentID)
      return yield* new InvalidRequestError({ message: "Set the bell on the top-level session, not on a subagent" })
  })

  return {
    get: Effect.fn("PushHandler.get")(function* () {
      return { data: yield* list.info() }
    }),
    register: Effect.fn("PushHandler.register")(function* (id: Push.DeviceID, payload: Push.Register) {
      const request = yield* HttpServerRequest.HttpServerRequest
      yield* devices.signsOn(id, request.headers[FROM_AWAY_HEADER] !== undefined)
      const data = yield* list.register(id, payload).pipe(Effect.mapError(invalid))
      yield* devices.notifies(id, payload.name)
      return { data }
    }),
    remove: Effect.fn("PushHandler.remove")(function* (id: Push.DeviceID) {
      yield* devices.silence(id)
      return HttpApiSchema.NoContent.make()
    }),
    update: Effect.fn("PushHandler.update")(function* (id: Push.DeviceID, payload: Push.DevicePatch) {
      return { data: yield* list.update(id, payload).pipe(Effect.mapError(notFound)) }
    }),
    setDeviceBell: Effect.fn("PushHandler.setDeviceBell")(function* (
      id: Push.DeviceID,
      sessionID: Session.ID,
      bell: Push.Bell,
    ) {
      yield* rejectSubagent(sessionID)
      return {
        data: yield* list.setDeviceBell(id, sessionID, bell).pipe(
          Effect.catchTags({
            "PushList.InvalidError": (error) => Effect.fail(invalid(error)),
            "PushList.NotFoundError": (error) => Effect.fail(notFound(error)),
          }),
        ),
      }
    }),
    removeDeviceBell: Effect.fn("PushHandler.removeDeviceBell")(function* (id: Push.DeviceID, sessionID: Session.ID) {
      yield* list.removeDeviceBell(id, sessionID).pipe(Effect.mapError(notFound))
      return HttpApiSchema.NoContent.make()
    }),
    setSessionBell: Effect.fn("PushHandler.setSessionBell")(function* (sessionID: Session.ID, bell: Push.Bell) {
      yield* rejectSubagent(sessionID)
      return { data: yield* list.setSessionBell(sessionID, bell).pipe(Effect.mapError(invalid)) }
    }),
    removeSessionBell: Effect.fn("PushHandler.removeSessionBell")(function* (sessionID: Session.ID) {
      yield* list.removeSessionBell(sessionID)
      return HttpApiSchema.NoContent.make()
    }),
    setSettings: Effect.fn("PushHandler.setSettings")(function* (settings: Push.Settings) {
      return { data: yield* list.setSettings(settings).pipe(Effect.mapError(invalid)) }
    }),
  }
})
