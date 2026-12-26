export * as Addon from "./addon.js"

// Add-ons are packages we publish and pin: one .tgz per package, listed with its exact version and sha256. Nothing is
// unpacked before the download matches. On is one `plugins` entry naming the unpacked folder; off takes it out.

import type { Addon } from "@openrho/schema/addon"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import pacote from "pacote"
import semver from "semver"

/** Our list of packages. A package's file and picture come from the same address as the list. */
export const LIST = "https://models.rhobear.ai/releases/openrho-addons/packages.json"

export interface Env {
  /** The folder packages are unpacked into. */
  readonly root: string
  /** The list's address. */
  readonly list: string
  /** This app's version; a development build that has none takes any package. */
  readonly app: string
  /** This computer as `platform-arch`: a package that names its systems is listed only on those. */
  readonly os: string
  readonly fetch: (url: string) => Promise<Response>
  /** The folders named in the settings' `plugins`. */
  readonly enabled: () => Promise<readonly string[]>
  readonly plugin: (directory: string, on: boolean) => Promise<void>
}

export class Refused extends Error {}

interface Entry {
  readonly name: string
  readonly title: string
  readonly line: string
  readonly picture?: string
  readonly price: string
  readonly version: string
  readonly app: string
  /** A system ("win32") or a system and processor ("win32-x64"); left out means all of them. */
  readonly os?: readonly string[]
  readonly url: string
  readonly sha256: string
  readonly size: number
}

const RECORD = "addon.json"
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

export async function list(env: Env): Promise<Addon.List> {
  const [published, local, enabled] = await Promise.all([
    read(env).catch(() => undefined),
    installed(env),
    env.enabled(),
  ])
  const names = new Set([...(published ?? []).map((entry) => entry.name), ...local.keys()])
  return {
    unreachable: published === undefined,
    items: [...names].flatMap((name) => {
      const have = local.get(name)
      const latest = published?.find((entry) => entry.name === name && fits(entry, env))
      const entry = latest ?? have
      if (!entry) return []
      return [
        {
          name,
          title: entry.title,
          line: entry.line,
          ...(entry.picture ? { picture: entry.picture } : {}),
          price: entry.price,
          version: entry.version,
          size: entry.size,
          ...(have ? { installed: have.version } : {}),
          on: have !== undefined && enabled.includes(folder(env, have)),
          update: have !== undefined && latest !== undefined && semver.gt(latest.version, have.version),
        },
      ]
    }),
  }
}

/** Get and Update: download, check, unpack beside what is there, then point the settings at it. */
export function install(env: Env, name: string) {
  return queue(env, async () => {
    const entry = (await read(env)).find((item) => item.name === name && fits(item, env))
    if (!entry) throw new Refused(`${name} is not in the list for this version of the app`)
    const previous = (await installed(env)).get(name)
    if (previous?.version === entry.version) return
    const bytes = await download(env, entry)
    await mkdir(env.root, { recursive: true })
    const staging = await mkdtemp(path.join(env.root, ".get-"))
    try {
      const file = path.join(staging, "package.tgz")
      const unpacked = path.join(staging, "package")
      await writeFile(file, bytes)
      // pacote strips the `package/` folder and skips links; tar refuses paths that leave the folder.
      await pacote.extract(`file:${file}`, unpacked, { cache: path.join(staging, "cache") })
      const manifest = await json(path.join(unpacked, "package.json"))
      if (manifest?.name !== entry.name || manifest?.version !== entry.version)
        throw new Refused(`The download is not ${entry.name} ${entry.version}`)
      const directory = folder(env, entry)
      await erase(directory)
      await mkdir(path.dirname(directory), { recursive: true })
      await retry(() => rename(unpacked, directory))
      const wanted = previous === undefined || (await env.enabled()).includes(folder(env, previous))
      if (previous) await env.plugin(folder(env, previous), false)
      await writeFile(path.join(env.root, entry.name, RECORD), JSON.stringify(entry))
      if (wanted) await env.plugin(directory, true)
      // The new version is on by now, so an old folder that will not go is left behind; Remove takes it later.
      if (previous) await erase(folder(env, previous)).catch(() => {})
    } finally {
      await erase(staging).catch(() => {})
    }
  })
}

export function turn(env: Env, name: string, on: boolean) {
  return queue(env, async () => {
    const have = (await installed(env)).get(name)
    if (!have) throw new Refused(`${name} is not installed`)
    await env.plugin(folder(env, have), on)
  })
}

/** Takes it out of the settings first, so a delete that fails leaves nothing running. */
export function remove(env: Env, name: string) {
  return queue(env, async () => {
    const have = (await installed(env)).get(name)
    if (!have) return
    await env.plugin(folder(env, have), false)
    // The version folder first: if Windows still holds it, the record stays and Remove can be pressed again.
    await erase(folder(env, have))
    await erase(path.join(env.root, have.name))
  })
}

// One change at a time: two Gets of one package would unpack over each other.
const queues = new Map<string, Promise<unknown>>()
function queue<A>(env: Env, run: () => Promise<A>) {
  const next = (queues.get(env.root) ?? Promise.resolve()).then(run, run)
  queues.set(
    env.root,
    next.catch(() => {}),
  )
  return next
}

function folder(env: Env, entry: Pick<Entry, "name" | "version">) {
  return path.join(env.root, entry.name, entry.version)
}

function fits(entry: Entry, env: Env) {
  if (entry.os && !entry.os.some((item) => item === env.os || item === env.os.split("-")[0])) return false
  return !semver.valid(env.app) || semver.satisfies(env.app, entry.app, { includePrerelease: true })
}

// Windows refuses to move or delete a file that a closing program or a virus scanner still holds.
const HELD = new Set(["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"])

export async function retry(run: () => Promise<unknown>, wait = 250, attempt = 1): Promise<void> {
  try {
    await run()
  } catch (error) {
    if (attempt >= 10 || !HELD.has((error as NodeJS.ErrnoException).code ?? "")) throw error
    await new Promise((resolve) => setTimeout(resolve, wait * attempt))
    return retry(run, wait, attempt + 1)
  }
}

function erase(target: string) {
  return retry(() => rm(target, { recursive: true, force: true }))
}

async function read(env: Env) {
  const response = await env.fetch(env.list)
  if (!response.ok) throw new Error(`The add-on list answered ${response.status}`)
  const body = (await response.json()) as { packages?: unknown }
  if (!Array.isArray(body.packages)) throw new Error("The add-on list is not a list")
  return body.packages.filter((item): item is Entry => usable(item, env.list))
}

function usable(item: unknown, list: string): item is Entry {
  if (typeof item !== "object" || item === null) return false
  const entry = item as Record<string, unknown>
  const text = ["name", "title", "line", "price", "version", "app", "url", "sha256"]
  if (text.some((key) => typeof entry[key] !== "string" || !entry[key])) return false
  const ours = (url: unknown) => typeof url === "string" && URL.parse(url)?.origin === new URL(list).origin
  return (
    typeof entry.size === "number" &&
    NAME.test(entry.name as string) &&
    semver.valid(entry.version as string) === entry.version &&
    semver.validRange(entry.app as string) !== null &&
    /^[a-f0-9]{64}$/.test(entry.sha256 as string) &&
    ours(entry.url) &&
    (entry.picture === undefined || ours(entry.picture)) &&
    (entry.os === undefined || (Array.isArray(entry.os) && entry.os.every((item) => typeof item === "string")))
  )
}

async function download(env: Env, entry: Entry) {
  const response = await env.fetch(entry.url)
  if (!response.ok) throw new Refused(`${entry.title} could not be downloaded (${response.status})`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength !== entry.size || createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
    throw new Refused(`${entry.title} was refused: the download does not match what we published`)
  return bytes
}

async function installed(env: Env) {
  const names = await readdir(env.root).catch(() => [])
  const records = await Promise.all(
    names.filter((name) => NAME.test(name)).map((name) => json(path.join(env.root, name, RECORD))),
  )
  return new Map(
    records.flatMap((record) => (record && usable(record, env.list) ? [[record.name, record] as const] : [])),
  )
}

async function json(file: string): Promise<Record<string, unknown> | undefined> {
  return readFile(file, "utf8")
    .then((text) => JSON.parse(text))
    .catch(() => undefined)
}
