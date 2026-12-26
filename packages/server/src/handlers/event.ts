import { Event } from "@openrho/schema/event"
import { Effect, Stream } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { EventFeed } from "../event-feed"
import { PairedDevices } from "../paired-devices"

export const EventHandler = HttpApiBuilder.group(Api, "server.event", (handlers) =>
  Effect.gen(function* () {
    const feed = yield* EventFeed.Service
    const devices = yield* PairedDevices.Service
    return handlers.handleRaw("event.subscribe", (ctx) =>
      Effect.gen(function* () {
        const device = yield* PairedDevices.Current
        // These hold whole commands. A phone whose terminals are off hears none, from the moment it is turned off.
        const allows =
          device &&
          ((type: string) =>
            /^(pty|persistent-pty|shell)\./.test(type) ? devices.terminals(device) : Effect.succeed(true))
        const output = Stream.unwrap(
          feed.subscribe(ctx.query.types, allows).pipe(
            Effect.map((subscription) =>
              Stream.make(
                EventFeed.frame({
                  id: Event.ID.create(),
                  type: "server.connected",
                  data: { stream: subscription.id, now: Date.now() },
                }),
              ).pipe(Stream.concat(subscription.events)),
            ),
          ),
        )
        // Often enough that a client notices a lost connection within seconds (client/src/solid/connection.ts).
        const heartbeat = Stream.tick("5 seconds").pipe(Stream.map(() => ": heartbeat\n\n"))
        return HttpServerResponse.stream(
          output.pipe(Stream.merge(heartbeat, { haltStrategy: "left" }), Stream.encodeText),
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
    )
  }),
)
