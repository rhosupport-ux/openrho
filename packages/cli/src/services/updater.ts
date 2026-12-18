import { Context, Effect, Layer } from "effect"
import { parse, type ParseError } from "jsonc-parser"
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
    super(input.detail, options)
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

export class Service extends Context.Service<Service, Interface>()("@opencode/cli/Updater") {}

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

/**
 * OpenRho is a hard fork: the engine ships inside the OpenRho desktop app, which is its one updater. The CLI never
 * asks OpenCode's servers (or Homebrew's or WinGet's) for a release, and never runs a package manager or install
 * script, all of which would replace OpenRho with OpenCode.
 */
export const desktopUpdate = () =>
  new UpgradeError({
    title: "OpenRho updates with its desktop app",
    detail: "This engine ships inside the OpenRho desktop app, which keeps it up to date.",
    retry: "Update from the OpenRho desktop app, or download the latest version at https://rhobear.ai/download.",
  })

export const layer = Layer.succeed(
  Service,
  Service.of({
    run: () => Effect.succeed(undefined),
    check: () =>
      Effect.succeed({
        type: "unavailable" as const,
        message: `${desktopUpdate().detail} ${desktopUpdate().retry}`,
      }),
    apply: () => Effect.fail(desktopUpdate()),
    method: () => Effect.succeed(undefined),
    managed: () => Effect.succeed(undefined),
    latest: () => Effect.fail(desktopUpdate()),
    upgrade: () => Effect.fail(desktopUpdate()),
    removal: () => undefined,
  }),
)

export * as Updater from "./updater"
export { action, type Action, type Policy } from "./updater-action"
