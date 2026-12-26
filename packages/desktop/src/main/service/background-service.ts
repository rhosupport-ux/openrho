import { app } from "electron"
import { randomBytes } from "node:crypto"
import type { Endpoint } from "@openrho/client/service"
import { Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { SidecarChanged } from "../../shared/ipc-rpc/events"
import { APP_ID, CHANNEL } from "../constants"
import { emitIpcEvent } from "../ipc-events"
import { ApplicationLifecycle } from "../lifecycle"
import { endsApp } from "../lifecycle/machine"
import { Shutdown } from "../lifecycle/shutdown"
import { getRendererWindows } from "../windows"
import { BackgroundServiceMachine } from "./background-service-machine"
import { cleanStages } from "./cli-stages"
import { keptStages, serviceVersion, shouldRetryEnsure } from "./cli-version"
import { DesktopCli, ownCopies, sharedEngines } from "./desktop-cli"
import { getKeepServiceRunning } from "./keep-running"
import { phoneAccess } from "./phone"
import { releaseOnQuit, serviceFile, serviceStart } from "./service-launch"
import { SidecarCredentials } from "./sidecar-credentials"
import { takeSidecarProbe } from "./sidecar-probe"

export * as BackgroundService from "./background-service"

const RegisteredService = Schema.Struct({
  version: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  password: Schema.optional(Schema.String),
})

// Handed to every service this app starts, and to nothing else: the quit releases the service with it, and only the
// service this app started takes it (releaseOnQuit).
const releaseKey = randomBytes(32).toString("base64url")

export interface Interface {
  readonly connection: Effect.Effect<SidecarCredentials.Data>
  readonly reconnect: Effect.Effect<SidecarCredentials.Data>
}

export class Service extends Context.Service<Service, Interface>()("openrho/desktop/BackgroundService") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | DesktopCli.Service>()
    const lifecycle = yield* ApplicationLifecycle.Service
    const shutdown = yield* Shutdown.Service

    const machine = yield* BackgroundServiceMachine.make({
      probe: probe().pipe(Effect.provide(context)),
      ensure: (mode) => ensure(mode).pipe(Effect.provide(context)),
      publish: (data) => {
        SidecarCredentials.set(data)
        // Every window moves its requests and event stream to the new origin, not only the one that reconnected.
        const event = new SidecarChanged({ url: data.url })
        getRendererWindows().forEach((win) => emitIpcEvent(win.webContents, event))
      },
    })

    // The service outlives the app unless the user turned that off, and even then the quit only releases a service
    // this app started: it ends once no other client (the CLI, the orb, a terminal) is attached and nothing is running
    // (releaseOnQuit). A relaunch or an update handoff keeps it either way: the next app adopts it, or replaces it when
    // it is older.
    const remove = yield* shutdown.add({
      stop: Effect.suspend(() => {
        if (!endsApp(lifecycle.state()) || lifecycle.computerEnding()) return Effect.void
        // The service this app is connected to, read before the machine lets it go.
        const connected = SidecarCredentials.get()
        const release = machine.dispose.pipe(Effect.andThen(stop(connected)), Effect.provide(context))

        if (!getKeepServiceRunning()) return release

        // A phone that reaches this computer keeps the service up, so closing the app has to let it go: it then tells
        // the phone that OpenRho was closed (core/rho/relay.ts), once nothing runs any more.
        return Effect.promise(() => phoneAccess().catch(() => false)).pipe(
          Effect.flatMap((on) => (on ? release : Effect.void)),
        )
      }),
      resume: Effect.void,
    })

    yield* Effect.addFinalizer(() => Effect.sync(remove))

    return Service.of({ connection: machine.connection, reconnect: machine.reconnect })
  }),
)

// A compatible service the entry module already found is adopted at once; the machine still verifies it with
// `ensure("initial")` (which also completes a terminal handoff), off the renderer's path.
const probe = Effect.fn("BackgroundService.probe")(function* () {
  const service = yield* Effect.promise(takeSidecarProbe)

  if (!service) return undefined
  const setup = yield* prepare("initial")

  return (yield* adopt(setup, service, true)).credentials
})

const ensure = Effect.fn("BackgroundService.ensure")(function* (mode: BackgroundServiceMachine.ConnectMode) {
  const runFork = Effect.runForkWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
  const setup = yield* prepare(mode)

  const run = (version = setup.version) =>
    setup.client.Service.ensure(
      serviceStart({
        file: setup.file,
        version,
        cli: setup.cli.command,
        isolated: setup.isolated,
        onStart: (reason, previousVersion) =>
          runFork(Effect.logInfo("v2 CLI background service starting", { reason, previousVersion })),
        releaseKey,
      }),
    )

  // One more try before the person sees anything: a first start can lose to a virus scanner or a busy computer.
  const service = yield* Effect.tryPromise(() =>
    run().catch((error) => {
      const message = error instanceof Error ? error.message : String(error)
      runFork(Effect.logWarning("v2 CLI background service did not start", { message }))

      if (!shouldRetryEnsure(message)) throw error

      return run(setup.version ?? setup.cli.version)
    }),
  )

  const ready = yield* adopt(setup, service, false)

  // Only packaged and isolated builds run a staged copy; any other binary sits in the source tree.
  // Keep both the bundled stage and the running server's stage so its executable stays on disk. This runs only
  // once `Service.ensure` settled which server runs, never for a probed one it may still replace.
  if (mode === "initial" && (app.isPackaged || setup.isolated) && setup.cli.binary && ready.runningVersion)
    runFork(
      cleanStages(setup.cli.binary, {
        keep: keptStages(setup.cli.version, ready.runningVersion),
        roots: [ownCopies()],
        shared: sharedEngines()?.root,
        app: APP_ID,
      }).pipe(Effect.catch((error) => Effect.logError("failed to clean staged v2 CLIs", { error }))),
    )

  return ready.credentials
})

const stop = Effect.fn("BackgroundService.stop")(function* (connected: SidecarCredentials.Data | undefined) {
  const reuse = !app.isPackaged && process.env.OPENRHO_DESKTOP_REUSE_SERVER === "1"

  // A reused development server belongs to whoever started it.
  if (reuse || connected === undefined) return

  const client = yield* Effect.promise(() => import("@openrho/client/service"))

  const auth =
    connected.password === null
      ? undefined
      : { type: "basic" as const, username: "opencode", password: connected.password }

  const released = yield* Effect.promise(() =>
    releaseOnQuit({
      url: connected.url,
      headers: client.Service.headers({ url: connected.url, auth }) ?? {},
      key: releaseKey,
    }),
  )

  yield* Effect.logInfo(
    released
      ? "released the v2 background service on quit: it ends once nothing uses it"
      : "leaving the v2 background service running on quit: it did not take this app's release; it ends once idle",
  )
})

const registration = Effect.fn("BackgroundService.registration")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem

  return yield* fs.readFileString(file).pipe(
    Effect.map((text) =>
      Option.getOrUndefined(Schema.decodeUnknownOption(Schema.fromJsonString(RegisteredService))(text)),
    ),
    Effect.orElseSucceed(() => undefined),
  )
})

const prepare = Effect.fn("BackgroundService.prepare")(function* (mode: BackgroundServiceMachine.ConnectMode) {
  yield* Effect.logInfo("starting v2 background service")
  const desktopCli = yield* DesktopCli.Service
  const reuse = !app.isPackaged && process.env.OPENRHO_DESKTOP_REUSE_SERVER === "1"
  const isolated = !app.isPackaged && !reuse && process.env.OPENRHO_DESKTOP_ISOLATED_SERVER === "1"
  const cli = yield* desktopCli.resolve
  const version = reuse ? undefined : serviceVersion({ channel: CHANNEL, isolated, mode, version: cli.version })

  if (isolated) process.env.XDG_STATE_HOME = app.getPath("userData")
  const client = yield* Effect.promise(() => import("@openrho/client/service"))

  const file = serviceFile(process.env, app.getPath("home"), reuse)

  return { cli, client, file, isolated, version }
})

const adopt = Effect.fn("BackgroundService.adopt")(function* (
  setup: Effect.Success<ReturnType<typeof prepare>>,
  service: Endpoint,
  probed: boolean,
) {
  if (service.auth?.type !== "basic") throw new Error("V2 CLI background service did not provide authentication")
  const url = new URL(service.url)

  if (url.hostname === "0.0.0.0") url.hostname = "127.0.0.1"

  const registered = yield* registration(setup.file ?? setup.client.fallback())
  const runningVersion = registered?.version

  yield* Effect.logInfo("v2 CLI background service ready", {
    version: setup.version,
    runningVersion,
    probed,
    ...endpoint(url.origin),
  })

  return {
    credentials: { url: url.origin, password: service.auth.password } satisfies SidecarCredentials.Data,
    runningVersion,
  }
})

function endpoint(url: string | undefined) {
  if (!url || !URL.canParse(url)) return {}
  const parsed = new URL(url)

  return { url, hostname: parsed.hostname, port: parsed.port }
}
