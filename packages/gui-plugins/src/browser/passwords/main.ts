// The saved passwords as the plugin's main part holds them, and what Settings may do with them.
import { readFile, realpath, rm, stat } from "node:fs/promises"
import type { Plugin } from "@openrho/plugin/gui/main"
import { displayHost } from "../host-display"
import type { PasswordImport } from "./ipc"
import { confirmPerson } from "./lock"
import { systemFile, systemSafe } from "./safe"
import { createPasswordStore, keepable, passwordSite } from "./store"

/** How long a copied password stays on the clipboard. */
const CLIPBOARD_MS = 60_000

/** How long the first page waits to hear whether passkeys are off. */
const SETTLE_MS = 3_000

const FILE_MAX = 10 * 1024 * 1024

type Caller = { readonly window: number }

export function createPasswords(input: { readonly ctx: Parameters<Plugin.MainSetup>[0]; readonly changed: () => void; readonly passkeysOff: () => void }) {
  const { ctx } = input
  const store = createPasswordStore({ safe: systemSafe, file: systemFile, passkeysHere: process.platform === "win32", changed: input.changed })
  // The file read last, which the person may have deleted once its passwords are here. Only this one, never a path a
  // window names.
  let imported: string | undefined
  let copied: { readonly text: string; readonly timer: ReturnType<typeof setTimeout> } | undefined

  const forget = async () => {
    if (!copied) return
    const { clipboard } = await import("electron")
    clearTimeout(copied.timer)

    // Only what we put there: the person may have copied something else since.
    if ((await clipboard.readText()) === copied.text) clipboard.clear()
    copied = undefined
  }

  const importFile = async (path: string): Promise<PasswordImport> => {
    await store.prepare()

    if (store.state().safe !== "ready") return { type: "failed", reason: "safe" }

    const text = await stat(path)
      .then((info) => (info.isFile() && info.size <= FILE_MAX ? readFile(path, "utf8") : undefined))
      .catch(() => undefined)

    if (text === undefined) return { type: "failed", reason: "read" }
    const { readPasswords } = await import("./csv")
    const read = readPasswords(text)

    if (!read) return { type: "failed", reason: "format" }
    const added = await store.add(read.found)
    imported = path

    return { type: "imported", added, known: read.found.length - added, skipped: read.skipped }
  }

  return {
    store,
    /** The choices are read, or are not known in time: a page then starts with the defaults. */
    settled: () => Promise.race([store.prepare(), new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS))]),
    ipc: {
      state: () => store.state(),
      prepare: () => store.prepare(),
      settings: async (next: Parameters<typeof store.settings>[0]) => {
        await store.settings(next)

        if (next.passkeys === false) input.passkeysOff()
      },
      save: async (typed: { readonly site: string; readonly username: string; readonly password: string }) => {
        const address = /^[a-z][a-z\d+.-]*:\/\//i.test(typed.site.trim()) ? typed.site.trim() : `https://${typed.site.trim()}`
        const site = passwordSite(address)

        if (!site) return "site" as const

        if (!keepable(typed.password)) return "short" as const
        await store.prepare()

        if (store.state().safe !== "ready") return "safe" as const
        await store.save({ site, path: new URL(address).pathname, username: typed.username.trim(), password: typed.password })

        return "saved" as const
      },
      allow: (item: { readonly id: string; readonly agent: boolean }) => store.allow(item.id, item.agent),
      copy: async (item: { readonly id: string }, caller: Caller) => {
        const known = store.state().items.find((one) => one.id === item.id)

        if (!known) return "refused" as const

        const sure = await confirmPerson(ctx.windows.get(caller.window), {
          reason: ctx.t("settings.passwords.copy.reason", { site: displayHost(known.site) }),
          yes: ctx.t("settings.passwords.copy.yes"),
          no: ctx.t("prompt.cancel"),
        })

        const entry = sure ? await store.open(item.id) : undefined

        if (!entry) return "refused" as const
        await forget()
        const { clipboard } = await import("electron")
        clipboard.writeText(entry.password)
        copied = { text: entry.password, timer: setTimeout(() => void forget(), CLIPBOARD_MS) }

        return "copied" as const
      },
      remove: (item: { readonly id: string }) => store.remove(item.id),
      clear: () => store.clear(),
      ask: () => store.ask(),
      importFile: (file: { readonly path: string }) => importFile(file.path),
      discardFile: async () => {
        if (!imported) return
        // The file the person chose may be a link: the passwords are in the file it names.
        const target = await realpath(imported).catch(() => imported)

        if (target !== undefined) await rm(target)

        if (target !== imported) await rm(imported, { force: true })
        imported = undefined
      },
    },
    /** A copied password does not outlive the app. */
    dispose: () => void forget(),
  }
}
