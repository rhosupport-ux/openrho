export * as ServerProcess from "./server-process"

import { NodeServices } from "@effect/platform-node"
import { Service } from "@openrho/client/effect/service"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { OPENRHO_ARTIFACT, OPENRHO_CHANNEL, OPENRHO_VERSION } from "./version"
import { AppProcess } from "@openrho/util/process"
import { randomBytes, randomUUID } from "node:crypto"
import { Duration, Effect, Option, Redacted, Schema } from "effect"
import { PersistentPty } from "@openrho/schema/persistent-pty"
import { HttpServer } from "effect/http"
import { NetAddress } from "effect/net"
import { Env } from "./env"
import { PortOwner } from "./services/port-owner"
import { ServiceConfig } from "./services/service-config"
import { RetainedImage } from "./services/retained-image"
import { ServiceRegistration } from "./services/service-registration"
import { WebUi } from "./services/web-ui"
import { databasePath } from "./database-path"
import { envPrefix } from "@openrho/util/env-prefix"
import { ignoredOldNames } from "@openrho/util/legacy-env"
import { adoptOldEnvironment } from "@openrho/util/legacy-name"

export type Mode = "default" | "service" | "stdio"

export type Options = {
  readonly mode: Mode
  readonly hostname?: string
  readonly port?: number
  readonly cors?: readonly string[]
}

// The process effect lives until server shutdown; tracing it would parent every request to one process-lifetime trace.
export const run = Effect.fnUntraced(function* (options: Options) {
  return yield* processEffect(options).pipe(
    Effect.provide(
      LayerNode.compile(LayerNode.group([Global.node, AppProcess.node]), {
        replacements: [
          Global.node.replace(
            Global.layerWith(process.env.OPENRHO_CONFIG_DIR ? { config: process.env.OPENRHO_CONFIG_DIR } : {}),
          ),
        ],
      }),
    ),
    Effect.provide(NodeServices.layer),
  )
})

const processEffect = Effect.fnUntraced(function* (options: Options) {
  const inherited = process.env.OPENRHO_PTY_HANDOFF
  delete process.env.OPENRHO_PTY_HANDOFF
  const handoff =
    inherited === undefined
      ? undefined
      : yield* Schema.decodeUnknownEffect(Schema.fromJsonString(PersistentPty.Handoff))(inherited).pipe(
          Effect.catch(() =>
            Effect.logWarning("Ignoring invalid PTY restart handoff; persistent terminals will start fresh").pipe(
              Effect.as(undefined),
            ),
          ),
        )
  const global = yield* Global.Service
  // A sandbox may deny $HOME; the service then keeps the cwd it was launched from.
  if (options.mode === "service")
    yield* Effect.try(() => process.chdir(global.home)).pipe(
      Effect.catch((cause) => Effect.logWarning("failed to change service directory to home", { cause })),
    )
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const foreground = options.mode === "default"
      // Once for each start of the service, not for each command.
      if (ignoredOldNames.length)
        yield* Effect.logWarning("old variable names are not read any more", { names: ignoredOldNames })
      // Taken in every mode, so a key handed to any server never reaches its sessions' tools.
      const releaseKey = ServiceConfig.takeReleaseKey()
      const registrationFile = options.mode === "service" ? yield* ServiceConfig.registrationFile() : undefined
      const config = options.mode === "service" ? yield* ServiceConfig.read() : {}
      const hostname = options.hostname ?? config.hostname ?? "127.0.0.1"
      const chosenPort = options.port ?? config.port
      const port = chosenPort ?? (options.mode === "service" ? ServiceConfig.defaultPort() : undefined)
      // The default port is one per computer, and another person signed in to it may already hold it. A port someone
      // chose is kept to: it is in a saved address or a firewall rule.
      const ownPort =
        options.mode === "service" && chosenPort === undefined ? ServiceConfig.ownPort(global.home) : undefined
      const incumbentAt = (port: number) =>
        Service.incumbent({ file: registrationFile, url: serviceURL(hostname, port) })
      if (registrationFile !== undefined && port !== undefined && (yield* incumbentAt(port)) !== undefined) return
      // Desktop can launch the service directly without injecting its saved environment.
      Object.assign(process.env, ServiceConfig.processEnv(config.env))
      adoptOldEnvironment(process.env, envPrefix)
      // Keep a package-manager or curl install replaceable while the service runs; Desktop updates its own copy.
      if (options.mode === "service" && process.platform === "win32" && RetainedImage.installed(global.home))
        yield* RetainedImage.retain(global.cache, "service")
      const { start } = yield* Effect.promise(() => import("@openrho/server/process"))
      const environmentPassword = yield* Env.password
      // Keep the lease credential out of the environment inherited by tools.
      if (options.mode === "stdio") {
        delete process.env.OPENRHO_PASSWORD
        delete process.env.OPENRHO_SERVER_PASSWORD
      }
      let password =
        options.mode === "service"
          ? config.password || randomBytes(32).toString("base64url")
          : environmentPassword
            ? Redacted.value(environmentPassword)
            : randomBytes(32).toString("base64url")
      if (!password) return yield* Effect.fail(new Error("Missing server password"))
      const instanceID = randomUUID()
      const transform = yield* WebUi.handler()
      const launchAt = (port: number | undefined) =>
        start(
          {
            app: {
              name: process.env.OPENRHO_CLIENT ?? OPENRHO_ARTIFACT,
              version: OPENRHO_VERSION,
              channel: OPENRHO_CHANNEL,
            },
            hostname,
            port,
            cors: options.cors ?? config.cors,
            password,
            pty: { handoff },
            simulation: truthy(process.env.OPENRHO_SIMULATE),
            database: {
              path: databasePath(global.data),
            },
            credentials: { store: "system" },
            models: {
              url: process.env.OPENRHO_MODELS_URL,
              file: process.env.OPENRHO_MODELS_PATH,
              fetch: !truthy(process.env.OPENRHO_DISABLE_MODELS_FETCH),
              // A build made from source keeps its own list unless an address is named.
              house:
                process.env.OPENRHO_MODELS_LIST_URL ??
                (OPENRHO_CHANNEL === "local" ? undefined : "https://models.rhobear.ai/catalog/v1/"),
              settings: process.env.OPENRHO_CONFIG_DIR,
              settingsFile: process.env.OPENRHO_CONFIG,
              settingsContent: process.env.OPENRHO_CONFIG_CONTENT,
            },
            config: {
              directory: process.env.OPENRHO_CONFIG_DIR,
              project: !truthy(
                process.env.OPENRHO_CONFIG_PROJECT_DISABLE ?? process.env.OPENRHO_DISABLE_PROJECT_CONFIG,
              ),
              // Config reads .claude only for skills; CLAUDE.md is gated under instructions.
              claude: !(
                truthy(process.env.OPENRHO_DISABLE_CLAUDE_CODE) ||
                truthy(process.env.OPENRHO_DISABLE_CLAUDE_CODE_SKILLS)
              ),
              file: process.env.OPENRHO_CONFIG,
              content: process.env.OPENRHO_CONFIG_CONTENT,
            },
            instructions: {
              claude: !(
                truthy(process.env.OPENRHO_DISABLE_CLAUDE_CODE) ||
                truthy(process.env.OPENRHO_DISABLE_CLAUDE_CODE_PROMPT)
              ),
            },
            windows: {
              gitbash: process.env.OPENRHO_GIT_BASH_PATH,
            },
            fs: {
              filewatcher: !truthy(
                process.env.OPENRHO_FILEWATCHER_DISABLE ?? process.env.OPENRHO_DISABLE_FILEWATCHER,
              ),
              fff:
                process.env.OPENRHO_DISABLE_FFF === undefined
                  ? process.platform !== "win32"
                  : !truthy(process.env.OPENRHO_DISABLE_FFF),
            },
          },
          registrationFile === undefined
            ? undefined
            : {
                idle: serviceIdle(),
                releaseKey,
                stoppedAt: Effect.promise(() => Service.stoppedAt(registrationFile)),
                onListen: (address, shutdown) =>
                  Effect.gen(function* () {
                    if (port !== undefined && port === ownPort) yield* ServiceConfig.keepPlace({ port, password })
                    else if (!config.password) yield* ServiceConfig.password(password)
                    const registrationInterval = process.env.OPENRHO_TEST_HOME
                      ? Number(process.env.OPENRHO_SERVICE_REGISTRATION_INTERVAL_MS)
                      : Number.NaN
                    return yield* ServiceRegistration.register({
                      address,
                      password,
                      id: instanceID,
                      file: registrationFile,
                      shutdown,
                      checkInterval:
                        Number.isFinite(registrationInterval) && registrationInterval > 0
                          ? registrationInterval
                          : undefined,
                    })
                  }),
              },
          transform,
        )
      // The server, or undefined when this person's own service holds the port, or "taken" when somebody else does.
      const serveAt = (port: number | undefined, movable: boolean) =>
        launchAt(port).pipe(
          Effect.catch((error) => {
            if (registrationFile === undefined || port === undefined || !addressInUse(error)) return Effect.fail(error)
            return Effect.gen(function* () {
              const bindTimeout = process.env.OPENRHO_TEST_HOME
                ? Number(process.env.OPENRHO_SERVICE_BIND_TIMEOUT_MS)
                : Number.NaN
              const wait = Number.isFinite(bindTimeout) && bindTimeout > 0 ? bindTimeout : 15_000
              const deadline = Date.now() + wait
              // A service of this person's that has only just bound the port registers well within this time.
              const moveAt = Date.now() + Math.min(3_000, wait / 2)
              const someoneElses = Service.mayOwn({ file: registrationFile, url: serviceURL(hostname, port) }).pipe(
                Effect.map((own) => !own),
              )
              while (Date.now() < deadline) {
                const found = yield* incumbentAt(port).pipe(Effect.timeoutOption(deadline - Date.now()))
                if (Option.isSome(found) && found.value !== undefined) return
                yield* Effect.sleep("100 millis")
                if (Date.now() >= deadline) break
                // Failed binds close their scope; a successful bind may take longer than this window to boot.
                const server = yield* launchAt(port).pipe(Effect.catchIf(addressInUse, () => Effect.void))
                if (server !== undefined) return server
                if (movable && Date.now() >= moveAt && (yield* someoneElses)) return "taken" as const
              }
              // One slow answer from the holder can use up the whole wait before it was asked whose it is.
              if (movable && (yield* someoneElses)) return "taken" as const
              const owner = yield* PortOwner.describe(port, hostname)
              return yield* Effect.fail(
                new Error(
                  `Managed service port ${port} on ${hostname} is already in use by ${owner ?? "another process"}. ` +
                    "Configure another port with `rho service set port <port>` and start the service again.",
                  { cause: error },
                ),
              )
            })
          }),
        )
      const first = yield* serveAt(port, ownPort !== undefined)
      // Whoever holds the default port was asked with the old password, and may be a stranger.
      if (first === "taken") password = randomBytes(32).toString("base64url")
      const server = first === "taken" ? yield* serveAt(ownPort, false) : first
      // Only a port that could still be moved from is ever answered as taken.
      if (server === "taken") return
      if (server === undefined) return
      // A computer that had the old tunnel on dials nobody for it any more. The app tells the person once.
      if (registrationFile !== undefined && config.remote !== undefined) {
        const { RhoRemote } = yield* Effect.promise(() => import("@openrho/server/rho-remote"))
        yield* RhoRemote.oldWay(global.data).pipe(
          Effect.andThen(ServiceConfig.forgetTunnel()),
          // A folder that cannot be written is no reason not to start; the next start tries again.
          Effect.catchCause((cause) => Effect.logWarning("the old tunnel's setting was not taken out", { cause })),
        )
      }
      // The phone reaches this computer through one outbound socket to the RHOBEAR relay; never a public port, and
      // never while managed policy denies remote access.
      if (
        !truthy(process.env.OPENRHO_SIMULATE) &&
        NetAddress.isInetAddress(server.address) &&
        (yield* server.remoteAccessDenied) === undefined
      ) {
        const bound = NetAddress.formatIp(server.address.address)
        const target =
          bound === "0.0.0.0" || bound === "::"
            ? `http://127.0.0.1:${server.address.port}`
            : HttpServer.formatAddress(server.address)
        const { RhoRemote } = yield* Effect.promise(() => import("@openrho/server/rho-remote"))
        yield* RhoRemote.run({ target, password, version: OPENRHO_VERSION, ...server.phone })
      }
      const url = HttpServer.formatAddress(server.address)
      console.log(options.mode === "stdio" ? JSON.stringify({ url }) : `server listening on ${url}`)
      if (foreground && !environmentPassword) console.log(`server password ${password}`)
      return yield* options.mode === "service"
        ? server.shutdown
        : options.mode === "stdio"
          ? waitForStdinClose()
          : Effect.never
    }).pipe(Effect.annotateLogs({ role: "server" })),
  )
})

// The background service serves every RHOBEAR program on the computer, so no one program's quit ends it. It ends itself
// after this long with no client attached, no session running and no automation waiting.
const SERVICE_IDLE = "15 minutes"

function serviceIdle() {
  const idle = process.env.OPENRHO_TEST_HOME ? Number(process.env.OPENRHO_SERVICE_IDLE_MS) : Number.NaN

  return Number.isFinite(idle) && idle > 0 ? Duration.millis(idle) : SERVICE_IDLE
}

function serviceURL(hostname: string, port: number) {
  return `http://${hostname.includes(":") ? `[${hostname}]` : hostname}:${port}`
}

function truthy(value?: string) {
  return value === "1" || value?.toLowerCase() === "true"
}

function addressInUse(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  if ("code" in error && error.code === "EADDRINUSE") return true
  return "cause" in error && addressInUse(error.cause)
}

function waitForStdinClose() {
  return Effect.callback<void>((resume) => {
    const close = () => resume(Effect.void)
    process.stdin.once("end", close)
    process.stdin.once("close", close)
    process.stdin.resume()
    if (process.stdin.readableEnded || process.stdin.destroyed) close()
    return Effect.sync(() => {
      process.stdin.off("end", close)
      process.stdin.off("close", close)
      process.stdin.pause()
    })
  })
}
