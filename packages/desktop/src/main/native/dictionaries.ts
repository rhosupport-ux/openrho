import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs"
import { join } from "node:path"

// Spelling dictionaries, never from Google. English ships with the app; another language is fetched from our own
// address when it is used. Chromium has no dictionary of its own for macOS, which uses the system's checker.
export const DICTIONARY_URL = "https://models.rhobear.ai/releases/dictionaries/"

// Their dictionaries state no licence we could read, so we do not host them and the app does not offer them.
const unlicensed = new Set(["af", "da", "fo", "sq"])

export function licensed(languages: readonly string[]) {
  return languages.filter((language) => !unlicensed.has(language.split("-")[0]))
}

/** Copies the shipped dictionaries into the folder Chromium reads, so none of them is fetched. */
export function seedDictionaries(from: string, to: string) {
  if (!existsSync(from)) return
  mkdirSync(to, { recursive: true })
  readdirSync(from)
    .filter((file) => file.endsWith(".bdic") && !existsSync(join(to, file)))
    .forEach((file) => copyFileSync(join(from, file), join(to, file)))
}
