import path from "node:path"
import type { EnsureOptions } from "@opencode/client/service"
import { notOlderThan } from "@opencode/client/service-version"
import { Option, Schema } from "effect"

const Released = Schema.Struct({ released: Schema.Boolean })

// rho: the CLI's app folder. Main does not bundle @opencode/util, so it repeats `cliName` from
// packages/util/src/brand.ts, like packages/client/src/service-probe.ts; the test holds them together.
const app = "rho"

/** The registration file a local-channel CLI service writes under the state directory. */
export function localServiceFile(stateHome: string) {
  return path.join(stateHome, app, "service-local.json")
}

/** What Desktop adds to the environment of the service it starts. */
export const serviceEnv: Readonly<Record<string, string>> = {
  // Gateway only: no signed-out OpenCode free models; chats run on the RHOBEAR catalog once signed in.
  OPENCODE_DISABLE_FREE_MODELS: "1",
}

/** Where Desktop looks for the service registration: a reused dev service's file, the local channel's, or the default. */
export function serviceFile(env: Readonly<Record<string, string | undefined>>, home: string, reuse: boolean) {
  if (reuse) return env.OPENCODE_DESKTOP_REUSE_SERVICE_FILE || undefined

  return env.OPENCODE_DESKTOP_SERVER_CHANNEL === "local"
    ? localServiceFile(env.XDG_STATE_HOME ?? path.join(home, ".local", "state"))
    : undefined
}

/** What Desktop hands `Service.ensure`; the client merges `env` over the inherited environment. */
export function serviceStart(options: {
  file: string | undefined
  version: string | undefined
  cli: readonly string[]
  isolated: boolean
  onStart: EnsureOptions["onStart"]
  /** Handed only to the service this app starts; the quit releases it with this key (releaseOnQuit). */
  releaseKey?: string
}): EnsureOptions {
  return {
    file: options.file,
    // Another RHOBEAR program may have started a newer service: Desktop uses it rather than putting its older server on
    // that service's database, and replaces only an older one (the Rust client's rule).
    version: options.version === undefined ? undefined : notOlderThan(options.version),
    env: options.releaseKey ? { ...serviceEnv, OPENCODE_SERVICE_RELEASE_KEY: options.releaseKey } : serviceEnv,
    // A fixed port makes a second contender fail to bind and back off; port 0 never collides, so two
    // services could boot against the same database.
    command: [
      ...options.cli,
      "serve",
      "--service",
      ...(options.isolated ? ["--hostname", "0.0.0.0", "--port", String(0x0c0c)] : []),
    ],
    onStart: options.onStart,
  }
}

/**
 * What Desktop's quit does to the background service, when the user has not asked to keep it running. One service
 * serves every RHOBEAR program, so Desktop only releases it, with the key it handed the service it started: the
 * service ends once no client is attached and nothing is running. A service another program started, or one that won
 * the start race against Desktop's, has another key and refuses. Whether the service took it; anything else (a refusal,
 * an error, no answer in time) leaves the service running, to end itself once idle. Nothing here stops it.
 */
export async function releaseOnQuit(input: {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly key: string
  readonly send?: (url: URL, init: RequestInit) => Promise<Response>
  readonly timeout?: number
}) {
  try {
    const response = await (input.send ?? fetch)(new URL("/api/service/release", input.url), {
      method: "POST",
      headers: { ...input.headers, "content-type": "application/json" },
      body: JSON.stringify({ key: input.key }),
      signal: AbortSignal.timeout(input.timeout ?? 2_000),
    })

    if (!response.ok) return false

    return Option.getOrUndefined(Schema.decodeUnknownOption(Released)(await response.json()))?.released === true
  } catch {
    return false
  }
}
