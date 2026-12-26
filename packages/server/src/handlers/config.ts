import { Addon } from "@openrho/core/addon"
import { App } from "@openrho/core/app"
import { Config } from "@openrho/core/config"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { ShellSelect } from "@openrho/core/shell/select"
import { ForbiddenError, InvalidRequestError, ServiceUnavailableError } from "@openrho/protocol/errors"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import path from "node:path"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"

// Runs one add-on change and answers with the cards as they are after it.
const addons = Effect.fnUntraced(function* (
  { data, version }: { data: string; version: string },
  change?: (env: Addon.Env) => Promise<unknown>,
) {
  const config = yield* Config.Service
  const settings = config.addons
  if (!settings) return yield* new ServiceUnavailableError({ message: "Add-ons need the app's own settings" })
  const context = yield* Effect.context()
  const run = Effect.runPromiseWith(context)
  const list = process.env.OPENRHO_ADDONS_URL ?? Addon.LIST
  const env: Addon.Env = {
    root: path.join(data, "packages"),
    list,
    app: version,
    os: `${process.platform}-${process.arch}`,
    fetch: (url) => fetch(url, { signal: AbortSignal.timeout(url === list ? 10_000 : 600_000) }),
    enabled: () => run(settings.enabled()),
    plugin: (directory, on) => run(settings.set(directory, on)),
  }
  return yield* Effect.tryPromise({
    try: async () => {
      await change?.(env)
      return Addon.list(env)
    },
    catch: (cause) =>
      cause instanceof Addon.Refused
        ? new InvalidRequestError({ message: cause.message })
        : new ServiceUnavailableError({
            message: cause instanceof Error ? cause.message : String(cause),
            service: "addon",
          }),
  })
})

const atTheComputer = Effect.gen(function* () {
  if (yield* PairedDevices.Current)
    return yield* new ForbiddenError({ message: "Only the computer itself can change this" })
})

const unwritten = (cause: { readonly message: string }) =>
  new ServiceUnavailableError({ message: cause.message, service: "config" })

export const ConfigHandler = HttpApiBuilder.group(
  Api,
  "server.config",
  Effect.fn(function* (handlers) {
    const here = { data: (yield* Global.Service).data, version: (yield* App.Service).version }
    return handlers
      .handle("config.get", () => Config.Service.use((config) => config.entries()))
      .handle("config.problems", () =>
        Config.Service.use((config) => (config.problems ? config.problems() : Effect.succeed([]))),
      )
      .handle(
        "config.update",
        Effect.fnUntraced(function* (ctx) {
          const config = yield* Config.Service
          if (!config.update) return yield* Effect.die(new Error("Config updates are unavailable"))
          return yield* config.update(ctx.payload).pipe(Effect.orDie)
        }),
      )
      .handle(
        "config.takeOut",
        Effect.fnUntraced(function* (ctx) {
          yield* atTheComputer
          const config = yield* Config.Service
          if (!config.takeOut) return yield* Effect.die(new Error("Config updates are unavailable"))
          return yield* config
            .takeOut(ctx.payload)
            .pipe(
              Effect.mapError((error) =>
                error instanceof Config.UnknownEntryError
                  ? new InvalidRequestError({ message: error.message })
                  : unwritten(error),
              ),
            )
        }),
      )
      .handle(
        "config.found",
        Effect.fnUntraced(function* () {
          yield* atTheComputer
          const config = yield* Config.Service
          return config.found ? yield* config.found() : []
        }),
      )
      .handle(
        "config.bring",
        Effect.fnUntraced(function* (ctx) {
          yield* atTheComputer
          const config = yield* Config.Service
          if (!config.bring) return yield* Effect.die(new Error("Config updates are unavailable"))
          const { key } = yield* config
            .bring(ctx.payload.id)
            .pipe(
              Effect.mapError((error) =>
                error instanceof Config.UnknownEntryError
                  ? new InvalidRequestError({ message: error.message })
                  : unwritten(error),
              ),
            )
          if (!key) return
          yield* (yield* Credential.Service).create({
            integrationID: Integration.ID.make(ctx.payload.id),
            label: `…${key.slice(-4)}`,
            value: { type: "key", key },
          })
        }),
      )
      .handle(
        "config.save",
        Effect.fnUntraced(function* (ctx) {
          yield* atTheComputer
          const config = yield* Config.Service
          if (!config.save) return yield* Effect.die(new Error("Config updates are unavailable"))
          yield* config.save(ctx.payload.entry).pipe(Effect.mapError(unwritten))
        }),
      )
      .handle("addon.list", () => addons(here))
      .handle("addon.install", (ctx) => addons(here, (env) => Addon.install(env, ctx.params.name)))
      .handle("addon.turn", (ctx) => addons(here, (env) => Addon.turn(env, ctx.params.name, ctx.payload.on)))
      .handle("addon.remove", (ctx) => addons(here, (env) => Addon.remove(env, ctx.params.name)))
      .handle(
        "config.shells",
        Effect.fnUntraced(function* () {
          const shell = yield* ShellSelect.Service
          if (!shell.list) return yield* Effect.die(new Error("Shell discovery is unavailable"))
          return yield* shell.list()
        }),
      )
  }),
)
