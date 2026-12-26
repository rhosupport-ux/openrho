export * as DesktopCli from "./desktop-cli"

import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import nodePath from "node:path"
import { promisify } from "node:util"
import { app } from "electron"
import { Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { APP_ID } from "../constants"
import { DesktopPaths } from "../paths"
import { BUNDLED_CLI_VERSION_KEY } from "../storage/keys"
import { getStore } from "../storage/store"
import { placeCli, placeSecretTool } from "./cli-place"
import { parseCliVersion, stageName } from "./cli-version"
import { DesktopCliState } from "./desktop-cli-state"
import { chooseEngine, enginePlace, noteOwn, type Engine } from "./engine-place"
import { signedByUs } from "./engine-signature"
import { warmExecutable } from "./warm-executable"

const execFileAsync = promisify(execFile)

// The first `--version` after an update can take several seconds while antivirus scans the executable.
const RUN_TIMEOUT_MS = 30_000

export interface Resolved {
  readonly version: string
  readonly command: readonly string[]
  readonly binary?: string
}

export interface Interface {
  readonly resolve: Effect.Effect<Resolved>
}

export class Service extends Context.Service<Service, Interface>()("openrho/desktop/DesktopCli") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    // A failed lookup (for example a stage copy that antivirus held open) runs again on the next use.
    const resolve = yield* DesktopCliState.make(
      make().pipe(Effect.provide(yield* Effect.context<FileSystem.FileSystem | Path.Path>()), Effect.orDie),
    )

    return Service.of({ resolve })
  }),
)

const make = Effect.fn("DesktopCli.resolve")(function* () {
  const development = !app.isPackaged && process.env.OPENRHO_DESKTOP_CLI_DEV
  const version = process.env.OPENRHO_VERSION ?? "local"

  const cli = development
    ? {
        version,
        // Bun's transpiler cache key includes the define table, and the dev version changes on every
        // run. Reading it from the inherited environment keeps the define fixed and the cache warm.
        command: [
          "bun",
          "run",
          "--cwd",
          development,
          "--define=OPENRHO_VERSION=process.env.OPENRHO_VERSION",
          "src/index.ts",
        ],
        binary: undefined,
      }
    : yield* resolveBundledCli(!app.isPackaged && process.env.OPENRHO_DESKTOP_ISOLATED_SERVER === "1")

  return cli satisfies Resolved
})

const resolveBundledCli = Effect.fn("DesktopCli.resolveBundled")(function* (isolated: boolean) {
  const path = yield* Path.Path
  const paths = yield* DesktopPaths.resolve

  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, executableName())
    : path.join(paths.developmentResourcesRoot, isolated ? developmentExecutableName() : executableName())

  yield* Effect.logInfo("v2 CLI executable resolved", { bundled, packaged: app.isPackaged })
  const version = yield* bundledVersion(bundled)
  const engine = app.isPackaged || isolated ? yield* installCli(bundled, version) : { version, path: bundled }

  return { version: engine.version, binary: engine.path, command: [engine.path] }
})

// Spawning the bundled executable for `--version` costs ~400 ms of startup on a 200 MB binary (and
// several seconds on the first launch after an update, while the antivirus scans it). The build
// writes the version next to the executable, so a packaged app never spawns; the per-identity cache
// covers executables that arrived without that file.
const bundledVersion = Effect.fn("DesktopCli.bundledVersion")(function* (bundled: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  // Synchronous on purpose: this sits on the path to the first window's IPC port, and a queued
  // async read waits behind everything else the main thread is doing at that moment.
  const shipped = yield* Effect.sync(() => {
    try {
      return readFileSync(path.join(path.dirname(bundled), "openrho-cli.version"), "utf8").trim()
    } catch {
      return ""
    }
  })

  if (shipped) {
    yield* Effect.logInfo("v2 CLI version bundled", { version: shipped })

    return shipped
  }

  const stat = yield* fs.stat(bundled).pipe(Effect.orElseSucceed(() => undefined))
  const identity = stat ? `${stat.size}:${Option.getOrUndefined(stat.mtime)?.getTime() ?? ""}` : undefined
  const store = getStore()
  const cached = Option.getOrUndefined(Schema.decodeUnknownOption(VersionCache)(store.get(BUNDLED_CLI_VERSION_KEY)))

  if (identity && cached?.path === bundled && cached.identity === identity) {
    yield* Effect.logInfo("v2 CLI version reused", { version: cached.version })

    return cached.version
  }

  const version = parseCliVersion(yield* run(bundled, ["--version"]))

  if (identity)
    store.set(BUNDLED_CLI_VERSION_KEY, { path: bundled, identity, version } satisfies typeof VersionCache.Type)

  return version
})

const VersionCache = Schema.Struct({ path: Schema.String, identity: Schema.String, version: Schema.String })

const ExecFailure = Schema.Struct({ stdout: Schema.optional(Schema.String), stderr: Schema.optional(Schema.String) })

const installCli = Effect.fn("DesktopCli.install")(function* (source: string, version: string) {
  const path = yield* Path.Path
  // x64 and ARM64 installers share these folders on Windows ARM64, so a same-version switch must not reuse the other copy.
  const stage = stageName(version)
  const shared = sharedEngines()
  const own = path.join(ownCopies(), stage, executableName())
  const common = shared && path.join(shared.root, stage, executableName())

  if (shared?.moves)
    yield* noteOwn(shared.root, {
      app: APP_ID,
      needs: version,
      program: process.execPath,
      bundled: source,
      stage,
    }).pipe(Effect.catch((error) => Effect.logWarning("could not note the app's own engine", { error })))

  // Without the bundled file (an installer that leaves it out) another program's engine may still do.
  const placed = yield* placeCli({
    bundled: source,
    moved: shared?.moves ? common : undefined,
    copied: (!shared?.moves && common) || own,
  }).pipe(
    Effect.tapError((error) => Effect.logWarning("v2 CLI executable not staged", { source, error })),
    Effect.option,
    Effect.map(Option.getOrUndefined),
  )

  if (placed) yield* Effect.logInfo(`v2 CLI staged executable ${placed.how}`, { source, path: placed.path, version })

  if (placed && process.platform === "linux")
    yield* placeSecretTool(path.dirname(source), path.dirname(placed.path)).pipe(
      Effect.catch((error) => Effect.logWarning("the app's secret-tool was not laid beside the engine", { error })),
    )

  if (placed && placed.how !== "reused" && process.platform === "win32") {
    const problem = yield* Effect.promise(() => warmExecutable(placed.path))
    yield* Effect.logInfo("v2 CLI executable scanned", { problem })
  }

  // A copy in the app's own data belongs to the app alone.
  const engine: Engine | undefined =
    shared && placed?.path !== own
      ? yield* chooseEngine({
          root: shared.root,
          app: APP_ID,
          program: process.execPath,
          version,
          own: placed && { path: placed.path, trusted: placed.how !== "reused" },
          executable: executableName(),
          signed: signedByUs,
        })
      : placed && { version, path: placed.path }

  if (!engine) return yield* Effect.fail(new Error(`No engine to start: ${source} is missing and none other is good`))

  if (engine.version !== version) yield* Effect.logInfo("engine of another program used", engine)

  return engine
})

/** Copies in the app's own data: where up to 2.5.10 kept them, and still the way out when the shared folder fails. */
export const ownCopies = () => nodePath.join(app.getPath("userData"), "cli")

/** The folder every program of ours takes the engine from (engine-place.ts). */
export const sharedEngines = () =>
  enginePlace({
    platform: process.platform,
    packaged: app.isPackaged,
    executable: process.execPath,
    appID: APP_ID,
    home: homedir(),
  })

const run = Effect.fn("DesktopCli.run")(function* (binary: string, args: string[]) {
  yield* Effect.logInfo("v2 CLI command started", { binary, args })

  const result = yield* Effect.tryPromise(() =>
    execFileAsync(binary, args, { windowsHide: true, timeout: RUN_TIMEOUT_MS }),
  ).pipe(
    Effect.tapError((error) => {
      const output = Option.getOrUndefined(Schema.decodeUnknownOption(ExecFailure)(error.cause))

      return Effect.logError("v2 CLI command failed", {
        args,
        error: error.cause instanceof Error ? error.cause.message : String(error.cause),
        stdout: output?.stdout?.trim() ?? "",
        stderr: output?.stderr?.trim() ?? "",
      })
    }),
  )

  const stdout = result.stdout.trim()
  const stderr = result.stderr.trim()
  yield* Effect.logInfo("v2 CLI command completed", { args, stdout, stderr })

  return stdout
})

function executableName() {
  return process.platform === "win32" ? "openrho-cli.exe" : "openrho-cli"
}

function developmentExecutableName() {
  return process.platform === "win32" ? "openrho-cli-dev.exe" : "openrho-cli-dev"
}
