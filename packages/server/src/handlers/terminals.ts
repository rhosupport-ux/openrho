import { TerminalService } from "@openrho/core/terminals"
import {
  ServiceUnavailableError,
  TerminalBusyError,
  TerminalConflictError,
  TerminalNotFoundError,
  TerminalRequestError,
} from "@openrho/protocol/errors"
import type { StopPayload, StreamQuery } from "@openrho/protocol/groups/terminals"
import type { Pty } from "@openrho/schema/pty"
import { Terminals } from "@openrho/schema/terminals"
import { Effect, Schema, Stream } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import { PairedDevices } from "../paired-devices"

const encode = Schema.encodeSync(Schema.fromJsonString(Terminals.StreamEvent))

const answer = (error: TerminalService.TerminalError) => {
  const { kind, message } = error
  switch (kind) {
    case "terminal_gone":
    case "name_unknown":
      return new TerminalNotFoundError({ kind, message })
    case "terminal_ended":
    case "tmux_missing":
    case "tmux_failed":
      return new TerminalConflictError({ kind, message })
    case "folder_missing":
    case "input_invalid":
      return new TerminalRequestError({ kind, message })
    case "terminal_busy":
      return new TerminalBusyError({ kind, message })
    case "unavailable":
      return new ServiceUnavailableError({ message, service: "openrho-pty" })
  }
}

/** `terminals.*` in the `server.experimental` group: the person's own terminals, from any of their devices. */
export const makeTerminals = Effect.gen(function* () {
  const terminals = yield* TerminalService.Service
  const devices = yield* PairedDevices.Service

  /** The phone that asks, by its name; nothing for the computer itself. Its switch is read in paired-devices.ts. */
  const phone = Effect.gen(function* () {
    const device = yield* PairedDevices.Current
    return device && (yield* devices.nameOf(device))
  })
  const run = <A>(effect: Effect.Effect<A, TerminalService.TerminalError>) => effect.pipe(Effect.mapError(answer))
  const done = <E>(effect: Effect.Effect<void, E>) => effect.pipe(Effect.map(() => HttpApiSchema.NoContent.make()))
  const data = <A, E>(effect: Effect.Effect<A, E>) => effect.pipe(Effect.map((data) => ({ data })))
  const unavailable = (error: TerminalService.TerminalError) =>
    new ServiceUnavailableError({ message: error.message, service: "openrho-pty" })

  return {
    list: () => data(terminals.list().pipe(Effect.mapError(unavailable))),
    open: (input: Terminals.OpenInput) => data(run(terminals.open(input))),
    input: (id: Pty.ID, input: Terminals.TypeInput) => done(run(terminals.type(id, input))),
    resize: (id: Pty.ID, input: Terminals.ResizeInput) => done(run(terminals.resize(id, input))),
    stop: (id: Pty.ID, input: StopPayload) => done(run(terminals.stop(id, input))),
    names: () => data(terminals.names()),
    setName: (name: Terminals.Name, target: Terminals.Target) =>
      data(
        terminals
          .setName(name, target)
          .pipe(Effect.mapError(({ message }) => new TerminalRequestError({ kind: "input_invalid", message }))),
      ),
    removeName: (name: Terminals.Name) => done(terminals.removeName(name)),
    stream: Effect.fn("TerminalsHandler.stream")(function* (id: Pty.ID, query: StreamQuery) {
      const name = yield* phone
      const events = yield* terminals.stream(id, { ...query, phone: name }).pipe(Effect.mapError(answer))
      const heartbeat = Stream.tick("15 seconds").pipe(Stream.map(() => ": heartbeat\n\n"))
      return HttpServerResponse.stream(
        events.pipe(
          Stream.map((event) => `event: ${event.type}\ndata: ${encode(event)}\n\n`),
          Stream.merge(heartbeat, { haltStrategy: "left" }),
          Stream.encodeText,
        ),
        {
          contentType: "text/event-stream",
          headers: {
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "X-Content-Type-Options": "nosniff",
          },
        },
      )
    }),
  }
})
