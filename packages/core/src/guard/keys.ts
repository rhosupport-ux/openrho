export * as GuardKeys from "./keys.js"

import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { EnvSecretRedact } from "../env-secret/redact.js"

const NAMED =
  /key|token|secret|pass|pwd|credential|private|auth|dsn|conn|webhook|(?:database|db|redis|mongo\w*|amqp)_ur[il]/i
const FILE = /^\.env(?:\.(?!example|sample|template|dist)[\w.-]+)?$/i
const LEFT_OUT = new Set(["node_modules", "dist", "build", "vendor", "target"])
const MAX_FILE = 64 * 1024
const MAX_FOLDERS = 200

// The name's last word says that the value itself is the key: `PAY_KEY`, not `KEY_PREFIX` or `AUTH_DOMAIN`.
const IS_KEY = /(?:key|token|secret|passw(?:or)?d|passphrase|pwd|credentials?)\d*$/i
// Meant to stand in a page everybody can read.
const OPEN = /^(?:NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|PUBLIC)_|public|publishable/i
const KNOWN =
  /^(?:[sr]k[-_]|gh[pousr]_|github_pat_|glpat-|A[KS]IA[A-Z\d]|xox[a-z]-|AIza|ya29\.|eyJ|SG\.|npm_|hf_|r8_|whsec_|shp\w{2}_|do[opr]_v1_)/

/** It looks like a key, so hiding it wherever it stands cannot take a name or an address out of a text. */
function telling(name: string, value: string) {
  if (value.length < 10 || /\s/.test(value) || OPEN.test(name) || /^pk[-_]/.test(value)) return false
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return /:\/\/[^/\s:@]*:[^/\s@]+@/.test(value)
  if (KNOWN.test(value)) return true
  // Under such a name even plain letters are the secret itself, when they are too long to be a word.
  if (/(?:secret|passw(?:or)?d|passphrase)\d*$/i.test(name) && /^[\w!#$%&*+=?-]{16,}$/.test(value)) return true
  // A word, a number, a path, a mail address, a domain.
  if (/^(?:[a-z]+|[\d.,:-]+|(?:[~./]|[A-Za-z]:\\)\S*|\S+@\S+\.[a-z]+|(?:[a-z\d-]+\.)+[a-z]{2,})$/i.test(value))
    return false
  const random = (value.match(/[A-Za-z\d]+/g) ?? [])
    .filter((part) => /\d/.test(part) && /[A-Za-z]/.test(part))
    .reduce((sum, part) => sum + part.length, 0)
  if (value.length >= 16 && random >= 12) return true
  return IS_KEY.test(name) && ((/\d/.test(value) && /[A-Za-z]/.test(value)) || /pass|pwd|secret/i.test(name))
}

const counts = (name: string, value: string) => NAMED.test(name) && telling(name, value)

/** The keys a project's `.env` files hold, by name. */
export function written(text: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.]*)[ \t]*=[ \t]*(.*)$/gm), (match) => {
      const quoted = /^(["'`])(.*?)\1/.exec(match[2])
      return [match[1], quoted ? quoted[2] : match[2].replace(/\s+#.*$/, "").trim()] as const
    }).filter(([name, value]) => counts(name, value)),
  )
}

/** Those of the project's `.env` files, its own and one folder down, and of what the engine itself was started with. */
export function known(roots: readonly string[], environment: Readonly<Record<string, string | undefined>>) {
  const started = Object.fromEntries(
    Object.entries(environment).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && counts(entry[0], entry[1]),
    ),
  )
  const found = roots.flatMap((root) => {
    const items = list(root)
    const folders = items
      .filter((item) => item.isDirectory() && !item.name.startsWith(".") && !LEFT_OUT.has(item.name))
      .slice(0, MAX_FOLDERS)
      .map((item) => path.join(root, item.name))
    // `packages/web/.env` is where a project of many parts keeps it.
    const parts = folders
      .filter((folder) => /^(?:packages|apps|services|libs)$/.test(path.basename(folder)))
      .flatMap((folder) =>
        list(folder)
          .filter((item) => item.isDirectory())
          .slice(0, MAX_FOLDERS)
          .map((item) => path.join(folder, item.name)),
      )
    return [root, ...folders, ...parts].flatMap((folder) =>
      (folder === root ? items : list(folder))
        .filter((item) => FILE.test(item.name))
        .map((item) => written(read(path.join(folder, item.name)))),
    )
  })
  return Object.assign({}, started, ...found) as Record<string, string>
}

export const redactor = (roots: readonly string[], environment: Readonly<Record<string, string | undefined>>) =>
  EnvSecretRedact.create(known(roots, environment))

const STANDS_FOR = /\[REDACTED(?::([\w.]+))?\]/g

/** The first stand-in for a hidden key in what a tool is about to write that is not in the file already. */
export function standIn(input: unknown, already: (file: string) => string | undefined) {
  const parts: string[] = []
  const walk = (value: unknown) => {
    if (typeof value === "string") parts.push(value)
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(walk)
  }
  walk(input)
  const found = parts.flatMap((part) => Array.from(part.matchAll(STANDS_FOR), (match) => match[0]))
  if (found.length === 0) return undefined
  const file =
    typeof input === "object" && input !== null && "path" in input && typeof input.path === "string"
      ? already(input.path)
      : undefined
  return found.find((item) => !file?.includes(item))
}

function list(folder: string) {
  try {
    return readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}

function read(file: string) {
  try {
    return statSync(file).size > MAX_FILE ? "" : readFileSync(file, "utf8")
  } catch {
    return ""
  }
}
