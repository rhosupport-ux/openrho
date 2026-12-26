import { ServerHandoff } from "@openrho/core/codemode/handoff-signal"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { TerminalService } from "@openrho/core/terminals"
import { PtyTicket } from "@openrho/core/pty/ticket"
import {
  ForbiddenError,
  InvalidRequestError,
  PtyNotFoundError,
  ServiceUnavailableError,
} from "@openrho/protocol/errors"
import {
  PTY_CONNECT_TICKET_QUERY,
  PTY_CONNECT_TOKEN_HEADER,
  PTY_CONNECT_TOKEN_HEADER_VALUE,
} from "@openrho/protocol/groups/persistent-pty"
import { Effect, Queue } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Socket } from "effect/socket"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"
import { ServerAuth } from "../auth"
import { CorsConfig, isAllowedRequestOrigin } from "../cors"
import { authorizedRequest, singleSearchParam } from "../middleware/authorization"
import { makeArtifact } from "./artifact"
import { makeBlob } from "./blob"
import { makeBrowserTunnel } from "./experimental/browser-tunnel"
import { makeAutomation } from "./automation"
import { makeEnvSecret } from "./env-secret"
import { makeHarness } from "./harness"
import { makeJob } from "./job"
import { makeMemoryDisk } from "./memory-disk"
import { makeMachine, makeMachineLink } from "./machine"
import { makePersistentPtyHandoff } from "./persistent-pty-handoff"
import { makeMediaGet } from "./media"
import { makePush } from "./push"
import { makeSpace } from "./space"
import { makeTerminals } from "./terminals"
import { type Outbound, runPtySocket } from "./pty-socket"

export const PersistentPtyHandler = HttpApiBuilder.group(Api, "server.experimental", (handlers) =>
  Effect.gen(function* () {
    const tickets = yield* PtyTicket.Service
    const devices = yield* PairedDevices.Service
    const cors = yield* CorsConfig
    const auth = yield* ServerAuth.Config
    const pty = yield* PersistentPty.Service
    const signal = yield* ServerHandoff.Service
    const endpoint = yield* makePersistentPtyHandoff({ pty, handoff: signal })
    const artifact = yield* makeArtifact
    const job = yield* makeJob
    const space = yield* makeSpace
    const mediaGet = yield* makeMediaGet
    const blob = yield* makeBlob
    const automation = yield* makeAutomation
    const machine = yield* makeMachine
    const machineLink = yield* makeMachineLink
    const browserTunnel = yield* makeBrowserTunnel
    const push = yield* makePush
    const envSecret = yield* makeEnvSecret
    const harness = yield* makeHarness
    const memoryDisk = yield* makeMemoryDisk
    const terminals = yield* makeTerminals

    return handlers
      .handleRaw("media.get", (ctx) => mediaGet(ctx.params.hash, ctx.request))
      .handle("blob.list", (ctx) => blob.list(ctx.query))
      .handleRaw("blob.create", (ctx) => blob.create(ctx.query, ctx.request))
      .handle("blob.get", (ctx) => blob.get(ctx.params.blobID))
      .handleRaw("blob.content", (ctx) => blob.content(ctx.params.blobID, ctx.request))
      .handle("blob.update", (ctx) => blob.update(ctx.params.blobID, ctx.payload))
      .handle("blob.remove", (ctx) => blob.remove(ctx.params.blobID))
      .handleRaw("browser.tunnel", (ctx) => browserTunnel(ctx.request))
      .handle("job.list", (ctx) => job.list(ctx.query))
      .handle("job.cancel", (ctx) => job.cancel(ctx.params.id))
      .handle("memoryDisk.state", () => memoryDisk.state())
      .handle("memoryDisk.place", (ctx) => memoryDisk.place(ctx.query.id))
      .handle("memoryDisk.processes", (ctx) => memoryDisk.processes(ctx.payload.pids))
      .handle("memoryDisk.clear", (ctx) => memoryDisk.clear(ctx.payload))
      .handle("memoryDisk.copies.read", () => memoryDisk.copies())
      .handle("memoryDisk.copies.update", (ctx) => memoryDisk.update(ctx.payload.enabled))
      .handle("memoryDisk.copies.run", (ctx) => memoryDisk.run(ctx.payload))
      .handleRaw("machine.link", (ctx) => machineLink(ctx.request))
      .handle("machine.list", () => machine.list())
      .handle("machine.add", (ctx) => machine.add(ctx.payload))
      .handle("machine.remove", (ctx) => machine.remove(ctx.params.name))
      .handle("machine.update", (ctx) => machine.update(ctx.params.name, ctx.payload))
      .handle("machine.file.ticket", (ctx) => machine.fileTicket(ctx.query.path))
      .handleRaw("machine.file.read", (ctx) => machine.fileRead(ctx.query.path, ctx.request, ctx.query.ticket))
      .handle("machine.file.list", (ctx) => machine.fileList(ctx.query.path))
      .handle("terminals.list", () => terminals.list())
      .handle("terminals.open", (ctx) => terminals.open(ctx.payload))
      .handleRaw("terminals.stream", (ctx) => terminals.stream(ctx.params.id, ctx.query))
      .handle("terminals.input", (ctx) => terminals.input(ctx.params.id, ctx.payload))
      .handle("terminals.resize", (ctx) => terminals.resize(ctx.params.id, ctx.payload))
      .handle("terminals.stop", (ctx) => terminals.stop(ctx.params.id, ctx.payload))
      .handle("terminals.names", () => terminals.names())
      .handle("terminals.name.set", (ctx) => terminals.setName(ctx.params.name, ctx.payload))
      .handle("terminals.name.remove", (ctx) => terminals.removeName(ctx.params.name))
      .handle("push.get", () => push.get())
      .handle("push.device.register", (ctx) => push.register(ctx.params.deviceID, ctx.payload))
      .handle("push.device.remove", (ctx) => push.remove(ctx.params.deviceID))
      .handle("push.device.update", (ctx) => push.update(ctx.params.deviceID, ctx.payload))
      .handle("push.device.session.set", (ctx) =>
        push.setDeviceBell(ctx.params.deviceID, ctx.params.sessionID, ctx.payload),
      )
      .handle("push.device.session.remove", (ctx) => push.removeDeviceBell(ctx.params.deviceID, ctx.params.sessionID))
      .handle("push.session.set", (ctx) => push.setSessionBell(ctx.params.sessionID, ctx.payload))
      .handle("push.session.remove", (ctx) => push.removeSessionBell(ctx.params.sessionID))
      .handle("push.settings.set", (ctx) => push.setSettings(ctx.payload))
      .handle("space.write", (ctx) => space.write(ctx.payload.changes))
      .handle("space.sync", (ctx) => space.sync(ctx.payload.spaces))
      .handle("space.subscribe", (ctx) => space.subscribe(ctx.payload))
      .handle("space.unsubscribe", (ctx) => space.unsubscribe(ctx.payload))
      .handle("space.reset", () => space.reset())
      .handle("secret.list", (ctx) => envSecret.list(ctx.query, ctx.request))
      .handle("secret.set", (ctx) => envSecret.set(ctx.payload, ctx.request))
      .handle("secret.remove", (ctx) => envSecret.remove(ctx.query, ctx.request))
      .handle("harness.scan", () => harness.scan())
      .handle("harness.live", () => harness.live())
      .handle("harness.import", (ctx) => harness.import(ctx.payload))
      .handle("harness.offer", (ctx) => harness.settleOffer(ctx.payload))
      .handle("harness.intake", (ctx) => harness.intake(ctx.payload))
      .handle("harness.programs", () => harness.programs())
      .handle("harness.handover", (ctx) => harness.handover(ctx.payload))
      .handle("artifacts.providers", (ctx) => artifact.providers(ctx.query, ctx.request))
      .handle("artifacts.list", (ctx) => artifact.list(ctx.query, ctx.request))
      .handle("artifacts.create", (ctx) => artifact.create(ctx.query, ctx.payload, ctx.request))
      .handle("artifacts.get", (ctx) => artifact.get(ctx.params.artifactID, ctx.query, ctx.request))
      .handle("artifacts.update", (ctx) => artifact.update(ctx.params.artifactID, ctx.query, ctx.payload, ctx.request))
      .handle("artifacts.delete", (ctx) => artifact.remove(ctx.params.artifactID, ctx.query, ctx.request))
      .handleRaw("artifacts.view", (ctx) => artifact.view(ctx.params.artifactID, ctx.query, ctx.request))
      .handle("automation.create", (ctx) => automation.create(ctx.payload))
      .handle("automation.list", (ctx) => automation.list(ctx.query))
      .handle("automation.get", (ctx) => automation.get(ctx.params.automationID))
      .handle("automation.pause", (ctx) => automation.pause(ctx.params.automationID))
      .handle("automation.stop", (ctx) => automation.stop(ctx.params.automationID))
      .handle("automation.runs", (ctx) => automation.runs(ctx.params.automationID, ctx.query))
      .handle("automation.resume", (ctx) => automation.resume(ctx.params.automationID))
      .handle("automation.run", (ctx) => automation.run(ctx.params.automationID))
      .handle("automation.delete", (ctx) => automation.remove(ctx.params.automationID))
      .handle(
        "persistentPty.read",
        Effect.fnUntraced(function* (ctx) {
          return { data: yield* pty.read(ctx.params.sessionID, ctx.query.lines).pipe(mapUnavailable) }
        }),
      )
      .handle(
        "persistentPty.list",
        Effect.fnUntraced(function* (ctx) {
          return { data: yield* pty.list(ctx.params.sessionID).pipe(mapUnavailable) }
        }),
      )
      .handle(
        "persistentPty.all",
        Effect.fnUntraced(function* () {
          // The person's own terminals belong to no chat and have their own list (terminals.ts).
          const all = yield* pty.list().pipe(mapUnavailable)
          return { data: all.filter((info) => info.sessionID !== TerminalService.GROUP) }
        }),
      )
      .handle(
        "persistentPty.create",
        Effect.fnUntraced(function* (ctx) {
          return {
            data: yield* pty
              .create(ctx.params.sessionID, {
                command: ctx.payload.command,
                args: ctx.payload.args,
                cwd: ctx.payload.cwd,
                title: ctx.payload.title,
                env: ctx.payload.env,
                cols: ctx.payload.size?.cols,
                rows: ctx.payload.size?.rows,
              })
              .pipe(
                Effect.catchTags({
                  "PersistentPty.InvalidCwdError": (error) =>
                    new InvalidRequestError({ message: error.message, kind: "invalid_cwd", field: "cwd" }),
                  "PersistentPty.UnavailableError": unavailable,
                }),
              ),
          }
        }),
      )
      .handle(
        "persistentPty.shutdown",
        Effect.fnUntraced(function* () {
          yield* endpoint.shutdown
          yield* pty.shutdown().pipe(mapUnavailable)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "persistentPty.handoff",
        Effect.fnUntraced(function* () {
          return yield* endpoint.handoff.pipe(mapUnavailable)
        }),
      )
      .handle(
        "persistentPty.get",
        Effect.fnUntraced(function* (ctx) {
          return { data: yield* pty.get(ctx.params.ptyID).pipe(mapTerminalError) }
        }),
      )
      .handle(
        "persistentPty.update",
        Effect.fnUntraced(function* (ctx) {
          if (ctx.payload.size)
            yield* pty
              .resize(ctx.params.ptyID, ctx.payload.size.cols, ctx.payload.size.rows, ctx.payload.attachmentID)
              .pipe(mapTerminalError)
          if (ctx.payload.title === undefined) return { data: yield* pty.get(ctx.params.ptyID).pipe(mapTerminalError) }
          return { data: yield* pty.rename(ctx.params.ptyID, ctx.payload.title).pipe(mapTerminalError) }
        }),
      )
      .handle(
        "persistentPty.snapshot",
        Effect.fnUntraced(function* (ctx) {
          return { data: yield* pty.snapshot(ctx.params.ptyID).pipe(mapTerminalError) }
        }),
      )
      .handle(
        "persistentPty.remove",
        Effect.fnUntraced(function* (ctx) {
          yield* pty.remove(ctx.params.ptyID).pipe(mapTerminalError)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "persistentPty.connectToken",
        Effect.fnUntraced(function* (ctx) {
          const request = yield* HttpServerRequest.HttpServerRequest
          if (
            request.headers[PTY_CONNECT_TOKEN_HEADER] !== PTY_CONNECT_TOKEN_HEADER_VALUE ||
            !isAllowedRequestOrigin(request.headers.origin, request.headers.host, cors)
          )
            return yield* new ForbiddenError({ message: "Invalid persistent PTY connect token request" })
          yield* pty.get(ctx.params.ptyID).pipe(mapTerminalError)
          const issued = yield* tickets.issue({ ptyID: ctx.params.ptyID })
          yield* devices.lend(issued.ticket)
          return { data: issued }
        }),
      )
      .handleRaw(
        "persistentPty.connect",
        Effect.fn("PersistentPtyHandler.connect")(function* (ctx) {
          if (!isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors))
            return HttpServerResponse.empty({ status: 403 })

          const params = yield* HttpServerRequest.ParsedSearchParams
          const ticket = singleSearchParam(params, PTY_CONNECT_TICKET_QUERY)
          if (ticket !== undefined && !(yield* tickets.consume({ ticket, ptyID: ctx.params.ptyID })))
            return HttpServerResponse.empty({ status: 403 })
          if (ticket === undefined && ServerAuth.required(auth) && !(yield* authorizedRequest(ctx.request, auth)))
            return HttpServerResponse.empty({ status: 401 })

          const cursor = Number(singleSearchParam(params, "cursor") ?? "0")
          const role = singleSearchParam(params, "role") === "observer" ? "observer" : "controller"
          const framedInput = singleSearchParam(params, "input_protocol") === "1"
          const attachmentID = singleSearchParam(params, "attachment_id") ?? crypto.randomUUID()
          const takeover = singleSearchParam(params, "takeover") === "true"
          if (!Number.isSafeInteger(cursor) || cursor < 0) return HttpServerResponse.empty({ status: 400 })

          const socket = yield* Effect.orDie(ctx.request.upgrade)
          const outbox = yield* Queue.unbounded<Outbound>()
          let attachment: PersistentPty.Attachment | undefined
          // Bun's native ws upgrade must start before asynchronous daemon I/O.
          const onOpen = Effect.gen(function* () {
            attachment = yield* pty
              .attach(ctx.params.ptyID, {
                cursor,
                attachmentID,
                role,
                takeover,
                onEvent: (event) => {
                  if (event.type === "output") Queue.offerUnsafe(outbox, event.data)
                  if (event.type === "resized")
                    Queue.offerUnsafe(
                      outbox,
                      JSON.stringify({ ...event, checkpoint: Buffer.from(event.checkpoint).toString("base64") }),
                    )
                  if (event.type !== "output" && event.type !== "resized")
                    Queue.offerUnsafe(outbox, JSON.stringify(event))
                },
                onEnd: () => Queue.offerUnsafe(outbox, new Socket.CloseEvent(1000)),
              })
              .pipe(
                Effect.catchTags({
                  "PersistentPty.NotFoundError": () => Effect.succeed(undefined),
                  "PersistentPty.UnavailableError": () => Effect.succeed(undefined),
                }),
              )
            if (!attachment) {
              Queue.offerUnsafe(outbox, new Socket.CloseEvent(4404, "terminal unavailable"))
              return
            }

            Queue.offerUnsafe(
              outbox,
              JSON.stringify({
                type: "attached",
                attachmentID,
                inputProtocol: framedInput ? 1 : 0,
                info: attachment.info,
                role: attachment.role,
                generation: attachment.generation,
                replay: {
                  requestedOffset: attachment.replay.requestedOffset,
                  availableOffset: attachment.replay.availableOffset,
                  endOffset: attachment.replay.endOffset,
                  truncated: attachment.replay.truncated,
                },
              }),
            )
            if (attachment.replay.data.length > 0) Queue.offerUnsafe(outbox, attachment.replay.data)
            Queue.offerUnsafe(
              outbox,
              JSON.stringify({ type: "replay_complete", endOffset: attachment.replay.endOffset }),
            )
            attachment.activate()
          })

          yield* runPtySocket({
            socket,
            outbox,
            onOpen,
            onMessage: (message) => {
              if (!attachment) return Effect.void
              const data = typeof message === "string" ? Buffer.from(message) : message
              if (!framedInput)
                return pty
                  .input(ctx.params.ptyID, attachmentID, attachment.info.size.cols, attachment.info.size.rows, data)
                  .pipe(Effect.ignore)
              if (data.byteLength < 5) return Effect.void
              const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
              const type = data[0]
              const cols = view.getUint16(1)
              const rows = view.getUint16(3)
              if ((type !== 0 && type !== 1) || cols === 0 || rows === 0) return Effect.void
              if (type === 0) return pty.control(ctx.params.ptyID, attachmentID, cols, rows).pipe(Effect.ignore)
              return pty.input(ctx.params.ptyID, attachmentID, cols, rows, data.subarray(5)).pipe(Effect.ignore)
            },
            ...(framedInput && { merge: mergeInput }),
            detach: () => attachment?.detach(),
          })
          return HttpServerResponse.empty()
        }),
      )
  }),
)

const MERGED_BYTES = 32 * 1024

/** Input frames that follow each other with the same size become one; any other frame stays where it stands. */
export function mergeInput(messages: readonly (string | Uint8Array)[]) {
  const merged: (string | Uint8Array)[] = []
  let run: Uint8Array[] = []
  const flush = () => {
    const [first, ...rest] = run
    if (first)
      merged.push(rest.length === 0 ? first : Buffer.concat([first, ...rest.map((frame) => frame.subarray(5))]))
    run = []
  }
  for (const message of messages) {
    const frame = typeof message === "string" ? undefined : message
    if (!frame || frame[0] !== 1 || frame.byteLength < 5) {
      flush()
      merged.push(message)
      continue
    }
    const same = run[0] && run[0].subarray(1, 5).every((byte, index) => byte === frame[index + 1])
    const size = run.reduce((sum, item) => sum + item.byteLength, 0)
    if (!same || size + frame.byteLength > MERGED_BYTES) flush()
    run.push(frame)
  }
  flush()
  return merged
}

const mapUnavailable = <A>(effect: Effect.Effect<A, PersistentPty.UnavailableError>) =>
  effect.pipe(Effect.catchTag("PersistentPty.UnavailableError", unavailable))

const mapTerminalError = <A>(effect: Effect.Effect<A, PersistentPty.NotFoundError | PersistentPty.UnavailableError>) =>
  effect.pipe(
    Effect.catchTags({
      "PersistentPty.NotFoundError": notFound,
      "PersistentPty.UnavailableError": unavailable,
    }),
  )

const notFound = (error: PersistentPty.NotFoundError) =>
  new PtyNotFoundError({ ptyID: error.ptyID, message: `PTY session not found: ${error.ptyID}` })

const unavailable = (error: PersistentPty.UnavailableError) =>
  new ServiceUnavailableError({ message: error.message, service: "openrho-pty" })
