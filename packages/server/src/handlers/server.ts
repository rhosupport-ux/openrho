import { hostname } from "node:os"
import { Duration, Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { MachineHealth } from "@openrho/core/rho/machine-health"
import { Global } from "@openrho/util/global"
import { ForbiddenError, UnauthorizedError } from "@openrho/protocol/errors"
import { PAIRED_OLDER_ID, PAIRING_NAME_HEADER } from "@openrho/protocol/groups/server"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { ServerInfo } from "../server-info"
import { EventFeed } from "../event-feed"
import { IdleExit } from "../idle-exit"
import { PairedDevices } from "../paired-devices"
import { ServerPairing } from "../pairing"
import { RemoteAccess } from "../remote-access"

export const ServerHandler = HttpApiBuilder.group(Api, "server.server", (handlers) =>
  Effect.gen(function* () {
    const pairing = yield* ServerPairing.Service
    const devices = yield* PairedDevices.Service
    const feed = yield* EventFeed.Service
    const release = yield* IdleExit.Release
    const global = yield* Global.Service
    const denied = yield* RemoteAccess.make
    const allowed = Effect.gen(function* () {
      const message = yield* denied
      if (message !== undefined) return yield* new ForbiddenError({ message })
    })
    // A lost phone must not let another in, or send the others away.
    const here = Effect.gen(function* () {
      if (yield* PairedDevices.Current)
        return yield* new ForbiddenError({ message: "Only the computer itself can pair and remove devices" })
    })

    return handlers
      .handle("server.info", () =>
        Effect.gen(function* () {
          const info = yield* ServerInfo.Service
          return {
            version: info.app.version ?? "unknown",
            pid: process.pid ?? 0,
            hostname: hostname() || undefined,
            urls: info.urls(),
            // Event streams, and the other requests running now (sockets among them), this one aside.
            clients: (yield* feed.size) + Math.max(0, (yield* release.requests).open - 1),
            paths: info.paths,
            health: yield* Effect.promise(() => MachineHealth.read(global.data)),
            capabilities: { persistentPty: PersistentPty.available },
          }
        }),
      )
      .handle("server.release", (ctx) =>
        release.request(ctx.payload.key).pipe(Effect.map((released) => ({ released }))),
      )
      .handle("server.pair", () => here.pipe(Effect.andThen(allowed), Effect.andThen(pairing.issue())))
      .handle("server.paired", () => here.pipe(Effect.andThen(devices.list())))
      .handle("server.pairedTerminals", (ctx) =>
        here.pipe(
          Effect.andThen(devices.setTerminals(ctx.params.deviceID, ctx.payload.on)),
          Effect.andThen(Effect.sync(() => HttpApiSchema.NoContent.make())),
        ),
      )
      .handle("server.unpair", (ctx) =>
        here.pipe(
          Effect.andThen(
            ctx.params.deviceID === PAIRED_OLDER_ID ? devices.removeOlder() : devices.remove(ctx.params.deviceID),
          ),
          Effect.andThen(Effect.sync(() => HttpApiSchema.NoContent.make())),
        ),
      )
      .handle(
        "server.connect",
        Effect.fnUntraced(function* (ctx) {
          yield* allowed
          const request = yield* HttpServerRequest.HttpServerRequest
          // Browser navigations ask for HTML; everything else is an API client that wants the token.
          const browser = request.headers.accept?.includes("text/html") === true
          const token = (yield* pairing.consume(ctx.params.code))
            ? yield* devices.add(
                PairedDevices.named(request.headers[PAIRING_NAME_HEADER], request.headers["user-agent"]),
              )
            : undefined
          if (token === undefined) {
            if (!browser) return yield* new UnauthorizedError({ message: "Pairing link expired or already used" })
            return HttpServerResponse.text(
              "This pairing link expired or was already used. Run `rho pair` to get a new one.",
              { status: 401 },
            )
          }
          if (!browser) return { token }
          return HttpServerResponse.redirect("/").pipe(
            HttpServerResponse.setCookieUnsafe(ServerAuth.sessionCookieName(request.headers.host), token, {
              path: "/",
              httpOnly: true,
              sameSite: "lax",
              maxAge: Duration.seconds(ServerAuth.SESSION_COOKIE_SECONDS),
            }),
          )
        }),
      )
  }),
)
