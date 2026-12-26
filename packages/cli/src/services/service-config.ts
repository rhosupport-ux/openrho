import { Global } from "@openrho/util/global"
import { OPENRHO_CHANNEL, OPENRHO_VERSION } from "../version"
import { Hash } from "@openrho/util/hash"
import { notOlderThan, Service } from "@openrho/client/effect/service"
import { OpenRho } from "@openrho/client/promise"
import { Effect, FileSystem, Option, Result, Schedule, Schema } from "effect"
import { randomBytes } from "crypto"
import path from "path"
import { selfCommand } from "../util/process"

// The CLI's service configuration file, plus the Service.EnsureOptions binding that
// points the client package's service operations at this CLI: which
// registration file (by channel), which version, and how to spawn openrho.

export const Info = Schema.Struct({
  disabled: Schema.optional(Schema.Boolean),
  // Left by versions before 2.6.0, which reached the phone through another company's tunnel. The service takes it out as
  // it starts and has the person told once. Whether the phone gets in now is the RHOBEAR account's switch, not this file's.
  remote: Schema.optional(Schema.Struct({ route: Schema.String })),
  // From the same time: the person accepted that tunnel. It is no yes to anything else.
  remoteAccepted: Schema.optional(Schema.Literal(true)),
  hostname: Schema.optional(Schema.String),
  port: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(65_535))),
  password: Schema.optional(Schema.String),
  cors: Schema.optional(Schema.Array(Schema.String)),
  env: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
export type Info = typeof Info.Type

export class InvalidError extends Schema.TaggedError<InvalidError>()("ServiceConfig.InvalidError", {
  path: Schema.String,
  issue: Schema.String,
}) {
  override get message() {
    return `Invalid service config at ${this.path}: ${this.issue}`
  }
}

const keys = ["disabled", "remote", "hostname", "port", "password", "cors", "env"] as const
type Key = (typeof keys)[number]

const decodeInfo = Schema.decodeUnknownResult(Schema.fromJsonString(Info))
// Earlier builds stored remote access as a boolean.
const decodeLegacy = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ ...Info.fields, remote: Schema.Boolean })),
)
const decodeRegistration = Schema.decodeUnknownEffect(Schema.fromJsonString(Service.Info))

export function filename(channel = OPENRHO_CHANNEL) {
  if (channel === "latest" || channel === "dev" || channel === "beta" || channel === "next") return "service.json"
  return `service-${channel.replace(/[^a-zA-Z0-9._-]/g, "-")}.json`
}

export function defaultPort(channel = OPENRHO_CHANNEL, platform = process.platform) {
  const port = channelPort(channel)
  // Windows hands out 0xC000-0xFFFF for outgoing connections, Hyper-V and WinNAT reserve blocks of that range at boot,
  // and WSL mirrored networking reserves a 4096-port block that usually covers 44620-48715. A reserved port fails as in
  // use while nothing listens on it. Moving into the 0x7000 block, below 32768, avoids all of them and keeps the low
  // 12 bits: 0xC0DE becomes 0x70DE.
  if (platform === "win32" && port >= 0x8000) return 0x7000 | (port & 0xfff)
  return port
}

// rho: its own ports, so rho and OpenRho can run their services side by side (OpenRho uses 0xc0de and 0xc0df).
function channelPort(channel: string) {
  if (channel === "latest" || channel === "dev" || channel === "beta" || channel === "next") return 0xc0e1
  if (channel === "local") return 0xc0e2
  return 10_000 + (Number.parseInt(Hash.fast(channel).slice(0, 8), 16) % 50_000)
}

/**
 * The port of a person who finds the default one taken, as by a second person signed in to the same computer. It follows
 * from the home folder, so all of one person's programs come to the same port and still share one service, and it lies
 * below every range `defaultPort` avoids.
 */
export function ownPort(home: string) {
  return 10_000 + (Number.parseInt(Hash.fast(home).slice(0, 8), 16) % 18_000)
}

export function legacyFilename(channel = OPENRHO_CHANNEL) {
  if (channel === "latest" || channel === "local") return
  return `service-${Hash.fast(channel)}.json`
}

export function versionBelongsToChannel(
  version: string | undefined,
  channel = OPENRHO_CHANNEL,
  installedVersion = OPENRHO_VERSION,
) {
  if (version === undefined) return false
  if (version === installedVersion) return true
  const prefix = `0.0.0-${channel}-`
  if (!version.startsWith(prefix)) return false
  return /^\d+(?:\.\d+)?$/.test(version.slice(prefix.length))
}

export const migrateRegistration = Effect.fnUntraced(function* (
  legacy: string,
  file: string,
  channel = OPENRHO_CHANNEL,
  installedVersion = OPENRHO_VERSION,
) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(legacy).pipe(Effect.option)
  if (Option.isNone(text)) return
  const registration = yield* decodeRegistration(text.value).pipe(Effect.option)
  if (Option.isNone(registration)) return
  if (!versionBelongsToChannel(registration.value.version, channel, installedVersion)) return
  yield* fs.writeFileString(file, text.value, { flag: "wx", mode: 0o600 }).pipe(Effect.ignore)
})

export const migrateConfig = Effect.fnUntraced(function* (legacy: string, file: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(legacy).pipe(Effect.option)
  if (Option.isNone(text)) return
  if (Result.isFailure(decodeInfo(text.value))) return
  yield* fs.writeFileString(file, text.value, { flag: "wx", mode: 0o600 }).pipe(Effect.ignore)
})

function configKey(key: string): Key {
  const found = keys.find((candidate) => candidate === key)
  if (found !== undefined) return found
  throw new Error(`Unknown service config key: ${key}`)
}

const paths = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const global = yield* Global.Service
  const name = filename()
  const legacy = legacyFilename()
  const file = path.join(global.state, name)
  return {
    fs,
    file,
    legacyConfigFile: legacy ? path.join(global.config, legacy) : undefined,
    legacyRegistrationFiles: [
      ...(legacy ? [path.join(global.state, legacy)] : []),
      ...(name !== "service.json" && OPENRHO_CHANNEL !== "local" ? [path.join(global.state, "service.json")] : []),
    ],
    configFile: path.join(global.config, name),
  }
})

// Clients find the service at its registration under XDG_STATE_HOME. A saved value would move the
// registration away from them, and children of the service (tool shells, a relaunched Desktop) would
// look for it in the wrong place, so the service keeps the state directory it was launched with.
export function processEnv(env: Info["env"]) {
  if (env === undefined) return undefined
  const { XDG_STATE_HOME: _state, ...rest } = env
  return rest
}

/**
 * The key the program that started this service handed it (OPENRHO_SERVICE_RELEASE_KEY), which alone can release it.
 * It is taken out of the environment, so no session's shell or tool, which inherit that environment, ever sees it.
 */
export function takeReleaseKey(env: Record<string, string | undefined> = process.env) {
  const key = env.OPENRHO_SERVICE_RELEASE_KEY

  delete env.OPENRHO_SERVICE_RELEASE_KEY

  return key || undefined
}

export const registrationFile = Effect.fnUntraced(function* () {
  const { file, legacyRegistrationFiles } = yield* paths
  yield* Effect.forEach(legacyRegistrationFiles, (legacy) => migrateRegistration(legacy, file))
  return file
})

export const options = Effect.fnUntraced(function* (input: { readonly checkVersion?: boolean } = {}) {
  return {
    file: yield* registrationFile(),
    // A service as new as this CLI or newer is used as it is; only an older one is replaced (the Rust client's rule).
    version: input.checkVersion ? notOlderThan(OPENRHO_VERSION) : undefined,
    env: processEnv((yield* read()).env),
    command: [...selfCommand(), "serve", "--service"],
  }
})

const matchesStar = /^\**[*?]\**$/

// Asks the service whether managed policy allows remote access, so a deny fails before the consent prompt and
// before the switch is turned. The service is started if needed and waited for: one that is still
// starting, or does not answer in time, has not said yes. Never mints a pairing code.
export const assertRemoteAllowed = Effect.fn("cli.service-config.assert-remote-allowed")(function* (
  client?: ReturnType<typeof OpenRho.make>,
) {
  const target =
    client ??
    (yield* Service.ensure(yield* options()).pipe(
      Effect.map((endpoint) => OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })),
    ))
  const global = yield* Global.Service
  const entries = yield* Effect.tryPromise(() => target.config.get({ location: { directory: global.config } }))
  const policy = entries
    .filter((entry) => entry.type === "document")
    .toReversed()
    .flatMap((entry) => entry.info.policies ?? [])
    .findLast((item) => item.action === "experimental.server.pair" && matchesStar.test(item.resource))
  if (policy?.effect === "deny")
    return yield* Effect.fail(new Error("Blocked by configuration policy: remote access is turned off"))
})

export const read = Effect.fn("cli.service-config.read")(function* () {
  const { fs, configFile, legacyConfigFile } = yield* paths
  if (legacyConfigFile) yield* migrateConfig(legacyConfigFile, configFile)
  const text = yield* fs.readFileString(configFile).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.undefined,
    ),
  )
  if (text === undefined) return {} satisfies Info
  const info = decodeInfo(text, { errors: "all" })
  if (Result.isSuccess(info)) return info.success
  const legacy = decodeLegacy(text)
  if (Option.isNone(legacy)) {
    return yield* new InvalidError({ path: configFile, issue: info.failure.message })
  }
  // Repair the file in place so every reader sees the same route.
  const { remote: enabled, ...rest } = legacy.value
  const repaired: Info = enabled ? { ...rest, remote: { route: route() } } : rest
  yield* write(repaired)
  return repaired
})

// 64 random bits as 16 hex characters, a valid DNS label.
function route() {
  return randomBytes(8).toString("hex")
}

const write = Effect.fn("cli.service-config.write")(function* (value: Info) {
  const { fs, configFile } = yield* paths
  const temp = configFile + "." + process.pid + ".tmp"
  yield* fs.makeDirectory(path.dirname(configFile), { recursive: true })
  yield* fs.writeFileString(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
  yield* fs.rename(temp, configFile).pipe(Effect.retry({ times: 20, schedule: Schedule.spaced("10 millis") }))
})

export const password = Effect.fn("cli.service-config.password")(function* (value?: string) {
  const existing = yield* read()
  if (value === undefined && existing.password) return existing.password
  const next = value ?? randomBytes(32).toString("base64url")

  // Keep one private credential across server restarts so discovered clients
  // can reconnect without exposing a password flag or environment variable.
  yield* write({ ...existing, password: next })
  return next
})

/** Takes the old tunnel's setting out. Nothing of the tunnel's own on disk is touched: another program may use it. */
export const forgetTunnel = Effect.fn("cli.service-config.forget-tunnel")(function* () {
  const { remote, remoteAccepted: _, ...next } = yield* read()
  if (remote !== undefined) yield* write(next)
})

/** Remembers where this person's service moved to, with the password made for it, so its address goes on working. */
export const keepPlace = Effect.fn("cli.service-config.keep-place")(function* (place: {
  readonly port: number
  readonly password: string
}) {
  yield* write({ ...(yield* read()), ...place })
})

/** Whether somebody is signed in to RHOBEAR here, and whether their phone reaches this computer through it. */
export const phone = Effect.fn("cli.service-config.phone")(function* () {
  const { RhoRemote } = yield* rhoRemote
  return RhoRemote.phone((yield* Global.Service).data)
})

/** What a person who is not signed in can do instead. */
export const signInToPair = [
  "Sign in to pair: run `rho auth login rhobear` here, then sign in with the same account in OpenRho on your phone.",
  "Or use an address of your own, such as Tailscale's: `rho pair --url https://your-computer.example`.",
].join("\n")

// Turning it off also ends the chats let in one by one, and forgets the old tunnel.
const letPhoneIn = Effect.fnUntraced(function* (enabled: boolean) {
  // A settings file that cannot be read is said first, as every other setting does.
  const { remote: tunnel } = yield* read()
  if (enabled && !(yield* phone()).signedIn) return yield* Effect.fail(new Error(signInToPair))
  // A service from before still holds the tunnel in its own process. A newer one took the setting out as it started.
  if (tunnel !== undefined) yield* stopForChange
  yield* forgetTunnel()
  const { RhoRemote } = yield* rhoRemote
  yield* RhoRemote.letPhoneIn((yield* Global.Service).data, enabled)
})

export const get = Effect.fn("cli.service-config.get")(function* (key?: string, name?: string) {
  if (key === undefined) {
    const { password: _password, ...safe } = yield* read()
    // The route is as sensitive as the password: it is the unguessable half of the remote address.
    return JSON.stringify(safe.remote === undefined ? safe : { ...safe, remote: {} }, null, 2)
  }
  const selected = configKey(key)
  if (selected !== "env" && name !== undefined) throw new Error(`Usage: rho service get ${selected}`)
  switch (selected) {
    case "disabled": {
      return String((yield* read()).disabled ?? false)
    }
    case "remote": {
      yield* read()
      return String((yield* phone()).on)
    }
    case "hostname": {
      return (yield* read()).hostname ?? ""
    }
    case "port": {
      const port = (yield* read()).port
      return port === undefined ? "" : String(port)
    }
    case "password": {
      return yield* password()
    }
    case "cors": {
      return JSON.stringify((yield* read()).cors ?? [], null, 2)
    }
    case "env": {
      const env = (yield* read()).env ?? {}
      return name === undefined ? JSON.stringify(env, null, 2) : (env[name] ?? "")
    }
  }
})

// Loaded only here: the server's code is slow to start, and few commands need it.
const rhoRemote = Effect.promise(() => import("@openrho/server/rho-remote"))

const forgetPhones = Effect.gen(function* () {
  const { RhoRemote } = yield* rhoRemote
  yield* RhoRemote.forgetPhones()
})

// Whoever changes the service starts it again with the change, so the chats at work go on then.
const stopForChange = Effect.gen(function* () {
  yield* Service.stop({ ...(yield* options()), restarting: true })
})

export const set = Effect.fn("cli.service-config.set")(function* (key: string, value: string, nestedValue?: string) {
  const selected = configKey(key)
  if (selected !== "env" && nestedValue !== undefined) throw new Error(`Usage: rho service set ${selected} <value>`)
  switch (selected) {
    case "disabled": {
      if (value !== "true" && value !== "false") throw new Error("Disabled must be true or false")
      if (value === "true") yield* Service.stop(yield* options())
      yield* write({ ...(yield* read()), disabled: value === "true" })
      return
    }
    case "remote": {
      if (value !== "true" && value !== "false") throw new Error("Remote must be true or false")
      yield* letPhoneIn(value === "true")
      return
    }
    case "hostname": {
      yield* stopForChange
      yield* write({ ...(yield* read()), hostname: value })
      return
    }
    case "port": {
      const port = Number(value)
      if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Port must be between 1 and 65535")
      yield* stopForChange
      yield* write({ ...(yield* read()), port })
      return
    }
    case "password": {
      yield* stopForChange
      yield* password(value)
      yield* forgetPhones
      return
    }
    case "env": {
      if (nestedValue === undefined) throw new Error("Usage: rho service set env <key> <value>")
      yield* stopForChange
      const existing = yield* read()
      yield* write({ ...existing, env: { ...existing.env, [value]: nestedValue } })
      return
    }
    case "cors": {
      const cors = value.split(",").map((origin) => origin.trim())
      if (
        cors.some((origin) => {
          const url = URL.parse(origin)
          return !url || (url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== origin
        })
      )
        throw new Error("CORS must be a comma-separated list of HTTP(S) origins without paths or trailing slashes")
      yield* stopForChange
      yield* write({ ...(yield* read()), cors })
      return
    }
  }
})

export const unset = Effect.fn("cli.service-config.unset")(function* (key: string, name?: string) {
  const selected = configKey(key)
  if (selected !== "env" && name !== undefined) throw new Error(`Usage: rho service unset ${selected}`)
  switch (selected) {
    case "disabled": {
      const { disabled: _disabled, ...next } = yield* read()
      yield* write(next)
      return
    }
    case "remote": {
      yield* letPhoneIn(false)
      return
    }
    case "hostname": {
      yield* stopForChange
      const { hostname: _hostname, ...next } = yield* read()
      yield* write(next)
      return
    }
    case "port": {
      yield* stopForChange
      const { port: _port, ...next } = yield* read()
      yield* write(next)
      return
    }
    case "password": {
      yield* stopForChange
      const { password: _password, ...next } = yield* read()
      yield* write(next)
      yield* forgetPhones
      return
    }
    case "env": {
      if (name === undefined) throw new Error("Usage: rho service unset env <key>")
      yield* stopForChange
      const existing = yield* read()
      const { [name]: _removed, ...env } = existing.env ?? {}
      const { env: _existingEnv, ...rest } = existing
      yield* write(Object.keys(env).length === 0 ? rest : { ...rest, env })
      return
    }
    case "cors": {
      yield* stopForChange
      const { cors: _cors, ...next } = yield* read()
      yield* write(next)
      return
    }
  }
})

export * as ServiceConfig from "./service-config"
