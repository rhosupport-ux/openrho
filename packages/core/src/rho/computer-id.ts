/**
 * A random name for this installation, made once and kept. It is not derived from the computer, says nothing about it,
 * and is sent only when a card is checked for free chat, so that one computer has the free amount once.
 */
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const ID = /^[A-Za-z0-9_-]{8,64}$/

export function installationID(home: string) {
  const path = join(home, "computer-id")
  try {
    const kept = readFileSync(path, "utf8").trim()
    if (ID.test(kept)) return kept
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  const id = randomUUID()
  mkdirSync(home, { recursive: true })
  writeFileSync(path, `${id}\n`, { mode: 0o600 })
  return id
}
