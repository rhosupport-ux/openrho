import { Context, Layer, Schema } from "effect"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Profile, roles, work, type Fields } from "@opencode/schema/rho-profile"
import { cloudBase, type Fetch } from "./device"
import { readCloudCredential, readCloudSessionState, rhoHome } from "./session"
import { systemVault } from "./credential-vault"

const decode = Schema.decodeUnknownSync(Profile)
const file = (home: string) => join(home, "about-you.json")

export function deviceProfile(home: string) {
  try {
    return decode(JSON.parse(readFileSync(file(home), "utf8")))
  } catch {
    return null
  }
}

export function saveDeviceProfile(home: string, revision: string | null, fields: Fields | null): Profile | null {
  const prior = deviceProfile(home)
  if ((prior?.revision ?? null) !== revision) throw new Error("Your answers changed. Load them again.")
  if (!fields) {
    rmSync(file(home), { force: true })
    return null
  }
  const role = fields.role === undefined ? prior?.role ?? null : fields.role
  const result: Profile = {
    role,
    role_other: role === "other" ? (fields.role === undefined ? prior?.role_other ?? null : fields.role_other?.trim() || null) : null,
    view_mode: fields.view_mode === undefined ? prior?.view_mode ?? null : fields.view_mode,
    answers: { openrho: { ...prior?.answers.openrho, ...fields.answers } },
    asked_by_app: "openrho",
    answered_at: new Date().toISOString(),
    revision: randomUUID(),
  }
  mkdirSync(home, { recursive: true })
  const temp = `${file(home)}.${process.pid}.tmp`
  try {
    writeFileSync(temp, JSON.stringify(result), { mode: 0o600 })
    renameSync(temp, file(home))
  } finally { rmSync(temp, { force: true }) }
  return result
}

export class ProfileRouteMissing extends Error {}

export async function cloudProfile(
  cloud: string, session: string, send: Fetch, method = "GET", body?: unknown, timeout = 15_000,
) {
  const response = await send(`${cloudBase(cloud)}/v1/account/profile`, {
    method,
    headers: { authorization: `Bearer ${session}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  })
  if (method === "GET" && response.status === 404) {
    const body: unknown = await response.json().catch(() => undefined)
    if (typeof body === "object" && body !== null && "error" in body && body.error === "not_found") {
      throw new ProfileRouteMissing("The account service does not have About you yet")
    }
  }
  if (!response.ok) throw new Error(`The profile request failed (HTTP ${response.status})`)
  const result = await response.json() as { profile?: unknown }
  return result.profile === null ? null : decode(result.profile)
}

export function aboutPerson(profile: Profile | null) {
  if (!profile || profile.answers.openrho?.remember !== true) return ""
  const selected = profile.answers.openrho?.work
  const lines = [
    profile.role && `Role: ${roles[profile.role]}.`,
    selected && `Builds: ${work[selected]}.`,
    profile.view_mode === "builder" && "Prefers to see the code and commands.",
    profile.view_mode === "results" && "Prefers progress and results.",
  ].filter(Boolean)
  return lines.length ? ["About this person", ...lines].join("\n") : ""
}

export class ProfileReader extends Context.Reference<() => Promise<Profile | null>>("@opencode/SessionProfile", {
  defaultValue: () => async () => null,
}) {}

export const profileNode = makeGlobalNode({
  service: ProfileReader,
  deps: [],
  layer: Layer.succeed(ProfileReader, async () => {
    const home = rhoHome()
    if (readCloudSessionState(home).status === "absent") return deviceProfile(home)
    const account = await readCloudCredential(systemVault({ home }), home)
    return account ? cloudProfile(account.url, account.token, fetch, "GET", undefined, 1500) : null
  }),
})
