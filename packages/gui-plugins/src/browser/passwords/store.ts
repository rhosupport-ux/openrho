// The saved sign-ins and the choices about them. Electron-free: the safe and the file come in from outside, so every
// rule here is tested without them. One file holds everything, sealed as a whole by the computer's own safe, and in it
// each password is sealed once more, so what lies in memory while the app runs is sealed too.
import { Option, Schema } from "effect"
import { cookieSite } from "../outside"
import type { PasswordItem, PasswordSafe, PasswordState } from "./ipc"
import { createUsedPasswords, SHORTEST } from "./used"

export type Safe = {
  /** The computer's own safe works here; a fixed key anybody knows, as Chromium's `basic_text`, does not count. */
  readonly available: () => Promise<boolean>
  readonly seal: (text: string) => Promise<Uint8Array>
  readonly open: (sealed: Uint8Array) => Promise<string>
}

export type SafeFile = {
  /** Undefined while there is none. */
  readonly read: () => Promise<Uint8Array | undefined>
  readonly write: (sealed: Uint8Array) => Promise<void>
  readonly remove: () => Promise<void>
}

const Entry = Schema.Struct({
  id: Schema.String,
  site: Schema.String,
  /** Where it was typed, without query or fragment: where a sign-in for the agent starts. */
  path: Schema.String,
  username: Schema.String,
  sealed: Schema.String,
  agent: Schema.Boolean,
})

type Entry = typeof Entry.Type

const Stored = Schema.Struct({
  version: Schema.Literal(1),
  offer: Schema.Boolean,
  agent: Schema.Literals(["ask", "never"]),
  passkeys: Schema.Boolean,
  quiet: Schema.Array(Schema.String),
  entries: Schema.Array(Entry),
})

type Stored = typeof Stored.Type

const empty: Stored = { version: 1, offer: true, agent: "ask", passkeys: true, quiet: [], entries: [] }

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Stored))

/**
 * The origin a password may be saved for and filled on: https, or this computer itself, whose traffic never leaves it.
 * Undefined for every other address, so nothing is ever sent readable over a network.
 */
export function passwordSite(address: string) {
  const url = URL.parse(address)

  if (!url || url.username || url.password) return undefined

  if (url.protocol === "https:") return url.origin

  return url.protocol === "http:" && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) ? url.origin : undefined
}

/** Whether an address is a program on this computer, over http or https. */
export const onThisComputer = (address: string) =>
  /^(?:(?:.+\.)?localhost\.?|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\])$/.test(new URL(address).hostname)

/** Long enough to be struck out of what an agent gets. A shorter one could not be hidden, so it is not kept. */
export const keepable = (password: string) => password.length >= SHORTEST

export type PasswordStore = ReturnType<typeof createPasswordStore>

export function createPasswordStore(input: { readonly safe: Safe; readonly file: SafeFile; readonly passkeysHere: boolean; readonly changed: () => void }) {
  let status: PasswordSafe = "loading"
  let stored = empty
  let preparing: Promise<void> | undefined
  let writes: Promise<unknown> = Promise.resolve()
  const used = createUsedPasswords()

  const load = async () => {
    const sealed = await input.file.read()

    // With a file there, a safe that does not answer is locked, not missing: it may open tomorrow.
    if (!(await input.safe.available())) return void (status = sealed ? "locked" : "missing")

    if (!sealed) return void (status = "ready")

    const value = await input.safe.open(sealed).then(
      (text) => Option.getOrUndefined(decode(text)),
      () => undefined,
    )

    // What cannot be opened is never written over: a safe that is only locked now may open it tomorrow.
    if (!value) return void (status = "locked")
    stored = value
    status = "ready"
  }

  const prepare = () =>
    (preparing ??= load()
      .catch(() => void (status = "locked"))
      .then(input.changed))

  // One change after the other, each on what the last one left; what is in memory changes only once it is on disk.
  const change = (next: (current: Stored) => Stored | Promise<Stored>) => {
    const run = writes.then(async () => {
      await prepare()

      if (status !== "ready") throw new Error("browser.passwords.unavailable")
      const value = await next(stored)

      if (value === stored) return
      await input.file.write(await input.safe.seal(JSON.stringify(value)))
      stored = value
      input.changed()
    })

    writes = run.catch(() => undefined)

    return run
  }

  const item = (entry: Entry): PasswordItem => ({ id: entry.id, site: entry.site, username: entry.username, agent: entry.agent })
  const seal = async (password: string) => Buffer.from(await input.safe.seal(password)).toString("base64")
  const secret = (entry: Entry) => input.safe.open(Buffer.from(entry.sealed, "base64"))
  const same = (a: { site: string; username: string }) => (b: Entry) => b.site === a.site && b.username === a.username

  return {
    prepare,
    used,
    state: (): PasswordState => ({
      safe: status,
      offer: stored.offer,
      agent: stored.agent,
      passkeys: stored.passkeys,
      passkeysHere: input.passkeysHere,
      quiet: stored.quiet.length,
      items: stored.entries.map(item).sort((a, b) => a.site.localeCompare(b.site) || a.username.localeCompare(b.username)),
    }),
    settings: (next: { readonly offer?: boolean; readonly agent?: "ask" | "never"; readonly passkeys?: boolean }) =>
      change((current) => ({ ...current, ...next })),
    /** The sign-ins saved for exactly this origin. */
    on: (site: string) => stored.entries.filter((entry) => entry.site === site).map(item),
    /**
     * The sign-ins the agent may ask for on a page: this origin's, else those of the same registrable domain, as a
     * page at `mail.example.com` signs in at `accounts.example.com`. Each is still filled on its own origin only.
     * Another port is another service, which the same cookies would sign in as well: it gets none.
     */
    near(site: string) {
      // A password of a program on this computer is the person's alone: the agent never signs in with one.
      const entries = stored.entries.filter((entry) => !onThisComputer(entry.site))
      const own = entries.filter((entry) => entry.site === site)

      if (own.length) return own.map(item)
      const here = new URL(site)
      const domain = cookieSite(here.hostname)

      return entries
        .filter((entry) => {
          const there = new URL(entry.site)

          return there.protocol === here.protocol && there.port === here.port && cookieSite(there.hostname) === domain
        })
        .map(item)
    },
    /** Where the sign-in starts, and its password: for main alone, just before it is filled. Used from then on. */
    async open(id: string) {
      const entry = stored.entries.find((entry) => entry.id === id)

      if (!entry) return undefined
      const password = await secret(entry)
      used.add(password, entry.username)

      return { site: entry.site, address: entry.site + entry.path, username: entry.username, password }
    },
    /** What saving this would do. `quiet`: the person said never for this site, turned the offer off, or it is too short to keep. */
    async weigh(found: { readonly site: string; readonly username: string; readonly password: string }) {
      if (status !== "ready" || !stored.offer || stored.quiet.includes(found.site) || !keepable(found.password)) return "quiet" as const
      const known = stored.entries.find(same(found))

      if (!known) {
        // A page that remembers the name sends none: the password says whose it is, where it is one we have.
        const others = found.username ? [] : stored.entries.filter((entry) => entry.site === found.site)
        const kept = await Promise.all(others.map(secret))

        return kept.includes(found.password) ? ("known" as const) : ("new" as const)
      }

      return (await secret(known)) === found.password ? ("known" as const) : ("changed" as const)
    },
    /** Saves a sign-in, or gives the one of that name on that site its new password. The agent's yes stays with it. */
    save: (found: { readonly site: string; readonly path: string; readonly username: string; readonly password: string }) =>
      change(async (current) => {
        if (!keepable(found.password)) throw new Error("browser.passwords.short")
        const known = current.entries.find(same(found))
        const sealed = await seal(found.password)

        return {
          ...current,
          quiet: current.quiet.filter((site) => site !== found.site),
          entries: known
            ? current.entries.map((entry) => (entry === known ? { ...entry, sealed, path: found.path } : entry))
            : [...current.entries, { id: crypto.randomUUID(), site: found.site, path: found.path, username: found.username, sealed, agent: false }],
        }
      }),
    /** Adds many at once, in one write. One that is there already keeps its password: a file is older than the app. */
    async add(found: readonly { readonly site: string; readonly path: string; readonly username: string; readonly password: string }[]) {
      let added = 0

      await change(async (current) => {
        const entries = [...current.entries]

        for (const one of found) {
          if (!keepable(one.password) || entries.some(same(one))) continue
          entries.push({ id: crypto.randomUUID(), site: one.site, path: one.path, username: one.username, sealed: await seal(one.password), agent: false })
          added++
        }

        return added ? { ...current, entries } : current
      })

      return added
    },
    allow: (id: string, agent: boolean) =>
      change((current) => ({ ...current, entries: current.entries.map((entry) => (entry.id === id ? { ...entry, agent } : entry)) })),
    /** Never offer to save on this site again. */
    hush: (site: string) =>
      change((current) => (current.quiet.includes(site) ? current : { ...current, quiet: [...current.quiet, site] })),
    ask: () => change((current) => (current.quiet.length ? { ...current, quiet: [] } : current)),
    remove: (id: string) => change((current) => ({ ...current, entries: current.entries.filter((entry) => entry.id !== id) })),
    /** Deletes every sign-in, also ones the safe no longer opens. The choices stay, unless they were in there with them. */
    clear() {
      const run = writes.then(async () => {
        await prepare()

        if (status === "missing") return
        await input.file.remove()
        const choices = { ...stored, entries: [] }
        // A store was locked because its file did not open, or because no safe works here at all: only one of them is over.
        const works = await input.safe.available().catch(() => false)
        const keep = status === "ready" && works

        if (keep) await input.file.write(await input.safe.seal(JSON.stringify(choices)))
        stored = keep ? choices : empty
        status = works ? "ready" : "missing"
        input.changed()
      })

      writes = run.catch(() => undefined)

      return run
    },
  }
}
