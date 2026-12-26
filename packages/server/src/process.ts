export * as ServerProcess from "./process"

import { NodeHttpServer } from "@effect/platform-node"
import { BrowserTunnelGateway } from "@openrho/core/experimental/browser-tunnel"
import { Bus } from "@openrho/core/bus"
import { SessionRestart } from "@openrho/core/session/execution/restart"
import { SessionExecution } from "@openrho/core/session/execution"
import { Automation } from "@openrho/core/automation"
import { Job } from "@openrho/core/job"
import { Shell } from "@openrho/core/shell"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { SessionMemory } from "@openrho/core/rho/memory"
import { SessionHarness } from "@openrho/core/session/harness/service"
import { SessionSearchBuild } from "@openrho/core/session/search-build"
import { InstallationEvent } from "@openrho/schema/installation-event"
import { hasPtyConnectTicketURL } from "@openrho/protocol/groups/pty"
import { hasPersistentPtyConnectTicketURL } from "@openrho/protocol/groups/persistent-pty"
import { hasBrowserTunnelUpgrade } from "@openrho/protocol/groups/experimental/browser-tunnel"
import { hasMcpClientTicketURL } from "@openrho/protocol/groups/mcp"
import { hasMachineFileTicketURL, isMachineLinkUpgrade } from "@openrho/protocol/groups/machine"
import { isPairingConnectURL } from "@openrho/protocol/groups/server"
import { Global } from "@openrho/util/global"
import { Cause, Context, Duration, Effect, Exit, Latch, Layer, Option, Ref, Scope } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerRequest, HttpServerResponse, UrlParams } from "effect/http"
import { NetAddress } from "effect/net"
import { createServer } from "node:http"
import { ServerAuth } from "./auth"
import { isAllowedCorsOrigin } from "./cors"
import { machinesEnabled } from "./handlers/machine"
import { authorizedRequest, unauthorizedResponse } from "./middleware/authorization"
import { REDACTED_URL_PARAMS, withoutParentSpan } from "./request-tracing"
import { RemoteAccess } from "./remote-access"
import { RequestSite } from "./request-site"
import { createRoutes } from "./routes"
import { ServerInfo } from "./server-info"
import { Status } from "./service-status"
import { EventFeed } from "./event-feed"
import { IdleExit } from "./idle-exit"
import type { ServerOptions } from "./options"

export interface Lifecycle<E = never, R = never> {
  readonly onListen: (
    address: NetAddress.SocketAddress,
    shutdown: Effect.Effect<void>,
  ) => Effect.Effect<Effect.Effect<void>, E, R>
  /** A background service ends itself after this long with no client attached, no session running and no automation
   * waiting, and can be released by the program that started it (IdleExit). Absent, it runs until it is stopped. */
  readonly idle?: Duration.Input
  /** The key the program that started this service holds, which alone can release it; absent, nobody can. */
  readonly releaseKey?: string | undefined
  /** When the service before this one was stopped to start again, if it was. */
  readonly stoppedAt?: Effect.Effect<number | undefined>
}

type App = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>

export type Transform = (app: App) => App

const errorResponseLogger = HttpMiddleware.make((app) =>
  HttpMiddleware.logger(
    Effect.tap(app, (response) =>
      response.status < 400 ? HttpMiddleware.withLoggerDisabled(Effect.void) : Effect.void,
    ),
  ),
)

export const start = Effect.fn("ServerProcess.start")(function* <E, R>(
  options: ServerOptions,
  lifecycle?: Lifecycle<E, R>,
  transform?: Transform,
) {
  const password = options.password
  if (!password) return yield* Effect.fail(new Error("Missing server password"))
  const hostname = options.hostname ?? "127.0.0.1"
  const port = Option.fromNullishOr(options.port)
  const shutdown = yield* Latch.make()
  const status = yield* Status.make()
  const bound = yield* listen({ hostname, port })
  const localURLs = () => {
    const address = bound.server.address()
    if (address === null || typeof address === "string") return []
    const host = address.family === "IPv6" ? `[${address.address}]` : address.address
    return ServerInfo.connectionURLs(`http://${host}:${address.port}`, hostname)
  }
  const urls = () => localURLs()
  const application = yield* Ref.make(Option.none<App>())
  // Off until the routes are up, which is when the flag can be read.
  const machinesFlag = yield* Ref.make(Effect.succeed(false))
  const app = dispatch(
    password,
    status,
    application,
    machinesFlag,
    options.app?.version ?? "unknown",
    urls,
    Global.Path.tmp,
  )
  // Request fibers may continue inbound trace context, but must not inherit the server startup parent.
  yield* bound.http
    .serve(
      (transform ? transform(app) : app).pipe(
        RequestSite.middleware(options),
        HttpMiddleware.compression(),
        HttpMiddleware.cors({ allowedOrigins: (origin) => isAllowedCorsOrigin(origin, options), maxAge: 86_400 }),
      ),
      errorResponseLogger,
    )
    .pipe(
      Effect.provide(NodeHttpServer.layerHttpServices),
      Effect.provideService(UrlParams.CurrentRedactedNames, REDACTED_URL_PARAMS),
      withoutParentSpan,
    )
  if (lifecycle)
    yield* lifecycle.onListen(bound.http.address, shutdown.open.pipe(Effect.asVoid)).pipe(
      Effect.flatMap((cleanup) =>
        Effect.addFinalizer(() => Scope.close(bound.scope, Exit.void).pipe(Effect.andThen(cleanup))),
      ),
      Effect.uninterruptible,
    )

  const parentScope = yield* Scope.Scope
  const applicationScope = yield* Scope.fork(parentScope)
  yield* Effect.addFinalizer(() =>
    status.beginStopping.pipe(
      Effect.andThen(Ref.set(application, Option.none())),
      Effect.andThen(Effect.sync(() => bound.server.closeAllConnections())),
    ),
  )

  // A phone that can reach this computer is a use of the service, until the program that started it quits.
  let phone = () => false
  let ended = false

  // Built without the startup span: route handlers and background fibers capture this context, and would
  // otherwise nest every request and session turn for the life of the process under one trace.
  const boot = Effect.gen(function* () {
    const context = yield* Layer.buildWithScope(
      createRoutes(
        {
          ...options,
          password,
        },
        urls,
      ).pipe(Layer.provideMerge(NodeHttpServer.layerHttpServices)),
      applicationScope,
    )
    if (lifecycle) {
      yield* installRestartContinuity(Context.get(context, SessionRestart.Service), lifecycle.stoppedAt).pipe(
        Effect.provideService(Scope.Scope, applicationScope),
      )
    }
    // Automations run from any server process (`service`, `openrho serve`, or `--standalone`); the table holds all their state.
    yield* Effect.forkIn(Context.get(context, Automation.Service).run, applicationScope)
    // Likewise the one-time session search build, once a location has sqlite_fts on.
    yield* Effect.forkIn(Context.get(context, SessionSearchBuild.Service).run, applicationScope)
    yield* Effect.forkIn(Context.get(context, SessionMemory.Service).backfill, applicationScope)
    // Chats written in Claude Code or Codex since the person said yes: at the start, then once an hour.
    yield* Effect.forkIn(
      Context.get(context, SessionHarness.Service)
        .look()
        .pipe(Effect.ignoreCause, Effect.andThen(Effect.sleep("1 hour")), Effect.forever),
      applicationScope,
    )
    const boundAddress = bound.server.address()
    if (boundAddress && typeof boundAddress !== "string") {
      const gateway = Context.get(context, BrowserTunnelGateway.Service)
      yield* gateway.addReservedLocalPort(boundAddress.port)
      yield* Scope.addFinalizer(applicationScope, gateway.removeReservedLocalPort(boundAddress.port))
    }
    const router = Context.get(context, HttpRouter.HttpRouter).asHttpEffect()
    let served = router
    if (lifecycle?.idle !== undefined) {
      const feed = Context.get(context, EventFeed.Service)
      const execution = Context.get(context, SessionExecution.Service)
      const automations = Context.get(context, Automation.Service)
      const jobs = Context.get(context, Job.Service)
      const locations = Context.get(context, LocationServiceMap.Service)
      const release = Context.get(context, IdleExit.Release)
      // Every request is held while it runs, a socket (terminal, machine link, browser tunnel) while it is open; once
      // the service is closing, new ones are refused.
      served = release.hold(
        router,
        Effect.sync(() => unavailable({ type: "stopping" })),
      )
      // The hold ends when the router returns; a streamed body can still be on its way, so Node's response counts too.
      IdleExit.trackResponses(bound.server, release)
      // Daemon commands belong to the server and outlive their Location, which may be closed while one still runs.
      const daemon = Context.get(context, Shell.Daemon)
      // Shell commands still running, in every open Location and in the daemon: a client may start one and only poll it.
      const shells = Effect.gen(function* () {
        let running = 0
        for (const ref of yield* locations.keys)
          for (const services of yield* locations.cachedContexts(ref))
            running += (yield* Context.get(services, Shell.Service).list()).length

        return running + (yield* daemon.running)
      }).pipe(Effect.scoped)
      // Use that outlives its request is read here: event streams, sessions, background jobs, automation runs and shell
      // commands. Starts that no request carries (an automation's timer) move the generation through `runs.started`.
      const activity = Effect.gen(function* () {
        const requests = yield* release.requests
        const runs = yield* automations.runs
        const using =
          requests.open > 0 ||
          requests.tracked > 0 ||
          (yield* feed.size) > 0 ||
          (yield* execution.active).size > 0 ||
          (yield* jobs.runningBackground).length > 0 ||
          runs.running > 0 ||
          (yield* shells) > 0 ||
          (phone() && !(yield* release.requested))

        return { using, generation: requests.generation + runs.started }
      })
      yield* release.watch(lifecycle.releaseKey)
      yield* Effect.forkIn(
        IdleExit.watch({
          activity,
          scheduled: automations.waiting,
          released: release.requested,
          close: (generation) =>
            release.close(activity.pipe(Effect.map((now) => !now.using && now.generation === generation))),
          shutdown: Effect.sync(() => (ended = true)).pipe(Effect.andThen(shutdown.open), Effect.asVoid),
          after: lifecycle.idle,
        }),
        applicationScope,
      )
    }
    yield* Ref.set(machinesFlag, yield* machinesEnabled.pipe(Effect.provide(context)))
    yield* Ref.set(application, Option.some(served))
    yield* status.ready
    const bus = Context.get(context, Bus.Service)
    return {
      address: bound.http.address,
      shutdown: shutdown.await,
      phone: {
        using: (holding: () => boolean) => {
          phone = holding
        },
        ended: () => ended,
      },
      /** Why managed policy turns off remote access, if it does. */
      remoteAccessDenied: yield* RemoteAccess.make.pipe(Effect.provide(context)),
      updateAvailable: (version: string) =>
        bus.publish(InstallationEvent.UpdateAvailable, { version }).pipe(Effect.asVoid),
      updated: (version: string) => bus.publish(InstallationEvent.Updated, { version }).pipe(Effect.asVoid),
    }
  }).pipe(
    withoutParentSpan,
    Effect.catchCause((cause) => {
      if (!lifecycle || Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause)
      return status.fail.pipe(
        Effect.andThen(
          Scope.close(applicationScope, Exit.failCause(cause)).pipe(
            Effect.catchCause((cleanupCause) =>
              Effect.logError("failed to clean up background service boot", { cause: cleanupCause }),
            ),
          ),
        ),
        Effect.andThen(Effect.logError("background service boot failed", { cause })),
        Effect.andThen(Effect.never),
      )
    }),
  )
  if (!lifecycle) return yield* boot
  return yield* Effect.raceFirst(boot, shutdown.await.pipe(Effect.andThen(Effect.interrupt)))
})

function listen(options: { readonly hostname: string; readonly port: Option.Option<number> }) {
  if (Option.isSome(options.port)) return bind(options.hostname, options.port.value)
  const next = (port: number): ReturnType<typeof bind> =>
    bind(options.hostname, port).pipe(
      Effect.catch((error) => (port < 65_535 && addressInUse(error) ? next(port + 1) : Effect.fail(error))),
    )
  return next(4096)
}

function bind(hostname: string, port: number) {
  return Effect.gen(function* () {
    const parentScope = yield* Scope.Scope
    const serverScope = yield* Scope.fork(parentScope)
    const server = createServer()
    return yield* Effect.gen(function* () {
      const http = yield* NodeHttpServer.make(() => server, { port, host: hostname })
      yield* Effect.addFinalizer(() => Effect.sync(() => server.closeAllConnections()))
      return { http, server, scope: serverScope }
    }).pipe(
      Effect.provideService(Scope.Scope, serverScope),
      Effect.onError((cause) => Scope.close(serverScope, Exit.failCause(cause))),
    )
  })
}

function addressInUse(error: unknown) {
  if (typeof error !== "object" || error === null || !("cause" in error)) return false
  const cause = error.cause
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "EADDRINUSE"
}

function dispatch(
  password: string,
  status: Status.Interface,
  application: Ref.Ref<Option.Option<App>>,
  machinesFlag: Ref.Ref<Effect.Effect<boolean>>,
  version: string,
  urls: () => ReadonlyArray<string>,
  tmp: string,
): App {
  const auth = ServerAuth.Config.of({ password: Option.some(password), username: "opencode" })
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const url = rawRequestURL(request.url)
    const state = yield* status.current
    const app = yield* Ref.get(application)
    const machines = yield* Ref.get(machinesFlag)
    const ready = state.type === "ready" && Option.isSome(app)
    if (request.method === "GET" && url?.pathname === "/api/info" && !ready) {
      if (!(yield* authorizedRequest(request, auth))) return unauthorizedResponse(request)
      return yield* infoResponse(status, version, urls, tmp)
    }
    const ticket =
      url !== undefined &&
      ((request.method === "GET" &&
        (hasPtyConnectTicketURL(url) || hasPersistentPtyConnectTicketURL(url) || hasMcpClientTicketURL(url))) ||
        ((request.method === "GET" || request.method === "HEAD") && hasMachineFileTicketURL(url)))
    if (
      !(url !== undefined && isPairingConnectURL(url)) &&
      (!ready ||
        (!ticket &&
          !hasBrowserTunnelUpgrade(request) &&
          // With machines off the link's path is an unknown route, and gets this 401 like one.
          !(isMachineLinkUpgrade(request) && (yield* machines)))) &&
      !(yield* authorizedRequest(request, auth))
    )
      return unauthorizedResponse(request)
    if (ready) return yield* app.value
    return unavailable(state)
  })
}

// Pre-router URL parsing must not normalize `..` or `//host`, nor allow `;` / `#` in the path portion before `?`,
// where FindMyWay splits query parameters differently from WHATWG URL.
function rawRequestURL(raw: string) {
  if (!raw.startsWith("/") || raw.startsWith("//")) return undefined
  const query = raw.indexOf("?")
  const pathname = query === -1 ? raw : raw.slice(0, query)
  if (/[;#\\]/.test(pathname) || pathname.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment)))
    return undefined
  return URL.parse(raw, "http://localhost") ?? undefined
}

const infoResponse = Effect.fnUntraced(function* (
  status: Status.Interface,
  version: string,
  urls: () => ReadonlyArray<string>,
  tmp: string,
) {
  const state = yield* status.current
  return HttpServerResponse.jsonUnsafe(
    { version, pid: process.pid, urls: urls(), paths: { tmp } },
    {
      status: state.type === "ready" ? 200 : state.type === "failed" ? 500 : 503,
      headers: state.type === "starting" || state.type === "stopping" ? { "retry-after": "1" } : undefined,
    },
  )
})

function unavailable(status: Status.State) {
  if (status.type === "failed")
    return HttpServerResponse.jsonUnsafe(
      {
        code: "service_failed",
        message: "The background service could not start.",
        action: "Run `rho service restart` after checking the service logs.",
      },
      { status: 503 },
    )
  return HttpServerResponse.jsonUnsafe(
    { code: status.type === "stopping" ? "service_stopping" : "service_starting" },
    { status: 503, headers: { "retry-after": "1" } },
  )
}

/**
 * The managed server owns restart continuity: right after an update or a restart of our own, the chats that were at work
 * go on by themselves. All others stand still: an old chat that wakes asks a model, which costs its person money, and
 * loads its folder with every helper.
 */
const installRestartContinuity = Effect.fnUntraced(function* (
  restart: SessionRestart.Interface,
  stoppedAt: Effect.Effect<number | undefined> = Effect.succeed(undefined),
) {
  yield* Effect.forkScoped(Effect.flatMap(stoppedAt, restart.begin))
})
