import { Context, Effect, Layer } from "effect"
import { parse, type ParseError } from "jsonc-parser"
import { spawn } from "node:child_process"
import { copyFile, mkdtemp, readdir, realpath, rename, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Policy } from "./updater-action"

// Kept so `upgrade --method` still parses and answers with the message below instead of a flag error.
export const methods = ["curl", "npm", "pnpm", "bun", "yarn", "vp", "brew", "winget"] as const

export type Method = (typeof methods)[number]
export type RunResult = { readonly type: "available" | "installed"; readonly version: string }
export type CheckResult = RunResult | { readonly type: "unavailable"; readonly message: string }

export class UpgradeError extends Error {
  readonly title: string
  readonly detail: string
  readonly command?: string
  readonly retry: string

  constructor(
    input: {
      readonly title: string
      readonly detail: string
      readonly command?: string
      readonly retry: string
    },
    options?: ErrorOptions,
  ) {
    super([input.detail, input.command].filter(Boolean).join(" "), options)
    this.name = "UpgradeError"
    this.title = input.title
    this.detail = input.detail
    this.command = input.command
    this.retry = input.retry
  }
}

export interface Interface {
  readonly run: (onInstall?: (version: string) => void) => Effect.Effect<RunResult | undefined>
  readonly check: () => Effect.Effect<CheckResult | undefined, Error>
  readonly apply: (version: string) => Effect.Effect<void, Error>
  readonly method: () => Effect.Effect<Method | undefined>
  /** Explains how to update a copy that Volta or mise manages, which `method` leaves undetected. */
  readonly managed: (version?: string) => Effect.Effect<UpgradeError | undefined, Error>
  readonly latest: (method?: Method) => Effect.Effect<string, Error>
  readonly upgrade: (method: Method, version: string) => Effect.Effect<void, Error>
  readonly removal: (
    method: Method,
  ) => { readonly command: ReadonlyArray<string>; readonly run: Effect.Effect<void, Error> } | undefined
}

export class Service extends Context.Service<Service, Interface>()("@openrho/cli/Updater") {}

export function decodePolicy(text: string): Policy | undefined {
  // The CLI only projects this host-level preference instead of initializing
  // the location-scoped server configuration graph.
  const errors: ParseError[] = []
  const input: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof input !== "object" || input === null) return
  if ("update" in input) {
    const value = input.update
    if (value === "disable" || value === "notify" || value === "auto") return value
    return
  }
  if (!("autoupdate" in input)) return
  if (input.autoupdate === false) return "disable"
  if (input.autoupdate === "notify") return "notify"
  if (input.autoupdate === true) return "auto"
}

export interface Here {
  readonly execPath: string
  readonly home: string
  readonly platform: NodeJS.Platform
  readonly localAppData?: string
  /** Where our one-line installers are served from. */
  readonly site: string
  /** What the installer is started with; this process's environment when not given. */
  readonly env?: NodeJS.ProcessEnv
}

/**
 * OpenRho is a hard fork: it never asks upstream's servers (or Homebrew's, or WinGet's) for a release, never runs a
 * package manager, and never installs OpenRho over itself. The desktop app updates the engine it ships. The copy our
 * own one-line installer put on a computer is replaced by running that installer again: it checks the SHA-256 (on
 * Windows the signature too) before it touches anything.
 */
export const make = (here: Here) => {
  const windows = here.platform === "win32"
  const line = windows ? "irm https://rhobear.ai/install.ps1 | iex" : "curl -fsSL https://rhobear.ai/install | sh"
  const program = windows
    ? path.join(here.localAppData ?? path.join(here.home, "AppData", "Local"), "rhobear", "bin", "rho.exe")
    : path.join(here.home, ".rhobear", "bin", "rho")
  const real = (file: string) =>
    realpath(file)
      .catch(() => file)
      .then((found) => (windows ? found.toLowerCase() : found))
  const installed = Effect.promise(async () => (await real(here.execPath)) === (await real(program)))
  const refusal = /ai\.rhobear\.engine|openrho-cli(\.exe)?$/i.test(here.execPath)
    ? new UpgradeError({
        title: "This rho came with the OpenRho desktop app",
        detail: "The desktop app keeps it up to date.",
        retry: "Update the OpenRho desktop app: https://rhobear.ai/download",
      })
    : new UpgradeError({
        title: "Our installer did not put this rho here",
        detail: "It is left as it is. To get the newest rho, run:",
        command: line,
        retry: "Run that line in a terminal.",
      })
  const failed = (cause: unknown) =>
    new UpgradeError(
      {
        title: "rho was not upgraded",
        detail: cause instanceof Error ? cause.message : String(cause),
        retry: "rho upgrade",
      },
      { cause },
    )
  const served = Effect.tryPromise({
    try: async () => {
      const response = await fetch(`${here.site}/${windows ? "install.ps1" : "install"}`, {
        signal: AbortSignal.timeout(30_000),
      })
      if (!response.ok) throw new Error(`${response.url} answered ${response.status}`)
      const script = await response.text()
      const name = windows ? "\\$DefaultVersion" : here.platform === "darwin" ? "MAC_VERSION" : "DEFAULT_VERSION"
      const version = script.match(new RegExp(`^${name}\\s*=\\s*["']([0-9]+\\.[0-9]+\\.[0-9]+)["']`, "m"))?.[1]
      if (!version) throw new Error("The installer on rhobear.ai names no version")
      return { script, version }
    },
    catch: failed,
  })
  const install = async (script: string, version: string) => {
    const env = here.env ?? process.env
    if (!windows)
      return execute(["sh", "-s", "--", "--version", version, "--no-modify-path"], { ...env, HOME: here.home }, script)
    // Windows cannot write over a running program but can rename it. The running one steps aside and a copy that
    // nobody runs takes its name at once: there is a rho.exe all along, whatever ends this (Escape, a closed window).
    const name = `${path.basename(program)}.old-`
    for (const file of await readdir(path.dirname(program)))
      if (file.startsWith(name)) await rm(path.join(path.dirname(program), file), { force: true }).catch(() => {})
    const aside = `${program}.old-${Date.now()}`
    await copyFile(program, `${program}.next`)
    await rename(program, aside)
    await rename(`${program}.next`, program).catch(async (cause) => {
      await rename(aside, program)
      throw cause
    })
    const folder = await mkdtemp(path.join(os.tmpdir(), "rho-upgrade-"))
    const file = path.join(folder, "install.ps1")
    await writeFile(file, script)
    const powershell = path.join(
      env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    )
    await execute([powershell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], {
      // Windows PowerShell 5.1 cannot load its own commands with PowerShell 7's module path, which comes down to us.
      ...Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== "psmodulepath")),
      OPENRHO_VERSION: version,
      OPENRHO_NO_MODIFY_PATH: "1",
    })
      .then(() => execute([program, "--version"], env))
      .catch(async (cause) => {
        // The installer may have moved the new program in before it failed, and one that does not start is no rho.
        await copyFile(aside, program).catch(() => {})
        throw cause
      })
      .finally(() => rm(folder, { recursive: true, force: true }))
  }
  const only = <A>(method: Method | undefined, effect: Effect.Effect<A, UpgradeError>) =>
    installed.pipe(
      Effect.flatMap((ours) => {
        if (!ours) return Effect.fail(refusal)
        if ((method ?? "curl") === "curl") return effect
        return Effect.fail(
          new UpgradeError({
            title: `This rho was not installed with ${method}`,
            detail: "Our installer put it here, so leave --method out.",
            retry: "rho upgrade",
          }),
        )
      }),
    )

  return Layer.succeed(
    Service,
    Service.of({
      run: () => Effect.succeed(undefined),
      check: () =>
        installed.pipe(
          Effect.map((ours) => ({
            type: "unavailable" as const,
            message: ours ? "Run `rho upgrade` in a terminal to get the newest version." : refusal.message,
          })),
        ),
      apply: () => Effect.fail(refusal),
      method: () => Effect.succeed(undefined),
      managed: () => Effect.succeed(undefined),
      latest: (method) => only(method, served.pipe(Effect.map((found) => found.version))),
      upgrade: (method, version) =>
        only(
          method,
          served.pipe(
            Effect.flatMap((found) => Effect.tryPromise({ try: () => install(found.script, version), catch: failed })),
          ),
        ),
      removal: () => undefined,
    }),
  )
}

export const layer = make({
  execPath: process.execPath,
  home: os.homedir(),
  platform: process.platform,
  localAppData: process.env.LOCALAPPDATA,
  site: "https://rhobear.ai",
})

function execute(command: string[], env: NodeJS.ProcessEnv, input?: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), { env })
    const output: Buffer[] = []
    child.stdout.on("data", (chunk) => output.push(chunk))
    child.stderr.on("data", (chunk) => output.push(chunk))
    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) return resolve()
      reject(new Error(Buffer.concat(output).toString().trim() || `The installer ended with ${code}`))
    })
    child.stdin.end(input)
  })
}

export * as Updater from "./updater"
export { action, type Action, type Policy } from "./updater-action"
