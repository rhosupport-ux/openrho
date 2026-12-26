export * as RestartNote from "./restart-note.js"

import { readFile, rm, writeFile } from "node:fs/promises"

const name = (file: string) => file + ".restart"

/**
 * Written by whoever stops the service to start it again, before it does: an update, a restart, a changed setting. The service
 * cannot write it itself, since on Windows a stop ends it at once. The next one reads it to tell such a stop from a crash
 * or a computer that was switched off, after which no chat goes on by itself.
 */
export async function leave(file: string) {
  await writeFile(name(file), JSON.stringify({ at: Date.now() }), { mode: 0o600 })
}

/** When the service was last stopped to start again. A note counts once, so reading it takes it away. */
export async function take(file: string): Promise<number | undefined> {
  const note: unknown = await readFile(name(file), "utf8")
    .then((text) => JSON.parse(text))
    .catch(() => undefined)
  await rm(name(file), { force: true }).catch(() => undefined)
  if (typeof note !== "object" || note === null || !("at" in note)) return
  return typeof note.at === "number" && Number.isFinite(note.at) ? note.at : undefined
}
