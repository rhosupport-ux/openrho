import { Schema } from "effect"
import type { TailscaleStep } from "./machine"

/**
 * What the tailscale CLI answered on this machine, as the pairing flow reads it: the sign-up is theirs, the login
 * URL is theirs, and Serve's HTTPS name is theirs. Only what the pairing dialog shows is parsed; the sign-in never
 * carries a key of ours.
 */

/** The fields of `tailscale status --json` and `tailscale up --json` the flow reads; the rest stays theirs. */
const State = Schema.fromJsonString(
  Schema.Struct({
    BackendState: Schema.optional(Schema.String),
    AuthURL: Schema.optional(Schema.String),
  }),
)

/** The state one `tailscale status --json` answers: installed and signed in, or waiting for the person. */
export function parseTailscaleCheck(stdout: string): TailscaleStep {
  const state = parseState(State, stdout)

  return state?.BackendState === "Running" ? { status: "ready" } : { status: "login-needed" }
}

/** What one `tailscale up --json` answers: the sign-in URL while the person is on it, or readiness. */
export function parseTailscaleLogin(stdout: string): TailscaleStep | undefined {
  const state = parseState(State, stdout)

  if (!state) return undefined

  return state.BackendState === "Running"
    ? { status: "ready" }
    : state.AuthURL
      ? { status: "login", url: state.AuthURL }
      : undefined
}

/** What one `tailscale serve --bg` answers: the HTTPS name it proxies, or Tailscale's own HTTPS setup link. */
export function parseTailscaleServe(stdout: string): TailscaleStep | undefined {
  const urls = [...stdout.matchAll(/https:\/\/[^\s]+/gi)].map((match) => match[0])

  for (const url of urls) {
    const parsed = URL.parse(url)

    if (parsed?.hostname.endsWith(".ts.net")) return { status: "served", address: parsed.origin }
  }

  return urls[0] ? { status: "https-off", url: urls[0] } : undefined
}

/** A command that failed because Tailscale is not on this machine answers that; anything else fails the call. */
export function parseTailscaleError(error: Error): TailscaleStep | undefined {
  return "code" in error && error.code === "ENOENT" ? { status: "not-installed" } : undefined
}

function parseState(schema: typeof State, stdout: string) {
  try {
    // SAFETY: the schema just parsed this value, and its fields are exactly the two strings below.
    return Schema.decodeUnknownSync(schema)(stdout) as {
      BackendState?: string
      AuthURL?: string
    }
  } catch {
    return undefined
  }
}