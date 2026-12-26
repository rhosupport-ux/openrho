export * as GuardPlace from "./place.js"

import nodePath from "node:path"
import os from "node:os"

export type Sort =
  /** In the chat's folder. */
  | "inside"
  /** In the folder for throwaway files. */
  | "scratch"
  | "outside"
  /** A key, a password, a sign-in. */
  | "key"
  /** What says what an agent may do. */
  | "rules"
  | "startup"
  | "system"
  /** Only known once it runs. */
  | "unknown"

export interface Where {
  readonly sort: Sort
  readonly path: string
  readonly exists: boolean | undefined
  /** The chat's folder itself, the home folder or a disk. */
  readonly whole: boolean
}

export interface Place {
  readonly folder: string
  readonly enter: (target: string | undefined) => Place
  readonly resolve: (target: string) => string | undefined
  readonly judge: (target: string) => Where
  /** The path lies in a folder the chat works in. In the home folder that does not make it the chat's to change. */
  readonly holds: (path: string) => boolean
  /** The folder for throwaway files. */
  readonly scratch?: string
  /** The command names a parent folder somewhere, so a variable in a path could lead out of the folder. */
  readonly strict: () => Place
}

export interface Input {
  readonly folder: string
  /** Folders the chat works in: its own and its project's. */
  readonly roots: readonly string[]
  readonly home?: string
  readonly rules: nodePath.PlatformPath
  readonly exists: (path: string) => boolean | undefined
  /** Follows links, so a link in the folder does not lead out of it unseen. */
  readonly real?: (path: string) => string
  /** OpenRho's own settings folders. */
  readonly own: readonly string[]
  /** Where OpenRho keeps its database, keys and door codes: `folder` with everything in it, `files` only what lies in it itself. */
  readonly vault?: { readonly folder?: string; readonly files?: string }
  readonly scratch?: string
  /** `cd` went somewhere only known once it runs. */
  readonly lost?: boolean
  readonly strict?: boolean
}

// A test's or an example's key file is not a key.
const KEY =
  /(?:^|\/)(?:\.env(?:\.(?!example|sample|template|dist)[\w.-]+)?|\.netrc|_netrc|\.pgpass|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?!\.pub)[\w.-]*|[\w.-]+\.(?:pem|p12|pfx|jks|keystore|kdbx|ppk)|credentials\.json|service-account[\w.-]*\.json|auth\.json|Login Data|Cookies|key4\.db|logins\.json|wallet\.dat)$|\/System32\/config\/(?:SAM|SYSTEM|SECURITY)$|\/\.ssh\/(?!(?:known_hosts|config|[\w.-]+\.pub)$)|\/\.aws\/(?:credentials|sso)|\/\.gnupg\/|\/\.kube\/config|\/\.docker\/config\.json|\/gcloud\/(?:credentials|application_default)|\/(?:Keychains|1Password|Bitwarden|KeePass)\b|\/etc\/(?:shadow|sudoers|ssl\/private)|^\/proc\/[^/]+\/(?:environ|mem|fd)|\/Microsoft\/(?:Credentials|Protect|Vault)\//i
/** Names a wildcard may stand for. */
export const KEY_NAMES = [
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  ".netrc",
  ".npmrc",
  ".pgpass",
  ".pypirc",
  ".git-credentials",
  ".htpasswd",
  "id_rsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials",
  "credentials.json",
  "auth.json",
]

/** Where they lie in a home folder. */
export const KEY_PLACES = [
  ".aws/credentials",
  ".ssh/id_rsa",
  ".ssh/id_ecdsa",
  ".ssh/id_ed25519",
  ".kube/config",
  ".docker/config.json",
  ".config/gcloud/application_default_credentials.json",
]

/** The engine's own password file, beside its settings: `service.json` or `service-<channel>.json`. */
export const SERVICE_FILE = /^service(?:-[\w.-]+)?\.json$/i

/** Whether a wildcard stands for this name. */
export function like(pattern: string, name: string) {
  const text = pattern
    .replace(/[.+^$(){}|\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  try {
    return new RegExp(`^${text}$`, "i").test(name)
  } catch {
    return true
  }
}

/** The key files a shell's wildcard could name; a leading dot has to be written out. */
export function wild(pattern: string) {
  const base = pattern.split(/[\\/]/).at(-1) ?? ""
  if (!/[*?[]/.test(base)) return []
  const text = base
    .replace(/[.+^$(){}|\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  try {
    const like = new RegExp(`^${text}$`)
    return KEY_NAMES.filter((name) => (base.startsWith(".") || !name.startsWith(".")) && like.test(name)).map(
      (name) => pattern.slice(0, pattern.length - base.length) + name,
    )
  } catch {
    return []
  }
}

/** Whether a wildcard's name may be the engine's own password file: `service-*.json`, `*-local.json`, `*.json`. */
function service(pattern: string) {
  if (SERVICE_FILE.test(pattern) || like(pattern, "service.json") || like(pattern, "service-local.json")) return true
  const start = pattern.search(/[*?[]/)
  if (start < 0) return false
  const head = pattern.slice(0, start).toLowerCase()
  const tail = pattern.slice(start).toLowerCase()
  // Any channel: `service-…` with a wildcard may be `service-<channel>.json`. One that starts inside `service-`, such
  // as `service?preview.json` or `s*preview.json`, may be it too when its end can close `.json`.
  return (
    head.startsWith("service-") ||
    ("service-".startsWith(head) && (tail.endsWith(".json") || ".json".startsWith(tail.replace(/^[*?[]+/, ""))))
  )
}

const RULES =
  /(?:^|\/)(?:(?:opencode|rho|openrho)\.jsonc?|\.(?:opencode|rho|openrho)\/(?!(?:skills?|plans?)\/).+|\.claude\/settings(?:\.local)?\.json)$/i
const STARTUP =
  /\/(?:\.bashrc|\.bash_profile|\.bash_login|\.profile|\.zshrc|\.zshenv|\.zprofile|\.zlogin|config\.fish|Microsoft\.PowerShell_profile\.ps1|profile\.ps1|\.xinitrc|\.xprofile)$|\/\.config\/(?:autostart|systemd)\/|\/Library\/Launch(?:Agents|Daemons)\/|\/Start Menu\/Programs\/Startup\/|\/etc\/(?:cron|init|systemd|profile|rc|crontab)|\/\.git\/(?:config$|hooks\/(?!.*\.sample$))|\/\.ssh\/(?:config|authorized_keys)$/i
const SYSTEM =
  /^(?:\/(?:etc|usr|bin|sbin|lib|lib64|boot|sys|proc|dev|opt|var|System|Library|Applications)(?:\/|$)|[A-Za-z]:\/(?:Windows|Program Files|Program Files \(x86\)|ProgramData)(?:\/|$))/i

/** The name alone says it is a key, a password or a sign-in: for a path on another computer. */
export const secret = (path: string) => KEY.test(path.replaceAll("\\", "/"))

export function make(input: Input): Place {
  const { rules } = input
  const windows = rules === nodePath.win32
  const slash = (path: string) => path.replaceAll("\\", "/")
  const same = (path: string) => (windows || process.platform === "darwin" ? slash(path).toLowerCase() : slash(path))
  const within = (path: string, root: string) => {
    // An empty name is no folder: nothing at all lies inside it.
    if (root === "") return false
    const [one, two] = [same(path), same(root).replace(/\/$/, "")]
    return one === two || one.startsWith(`${two}/`)
  }

  const resolve = (target: string) => {
    let path = target.replace(/^["']|["']$/g, "")
    const home = input.home
    if (home !== undefined)
      path = path.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|\$env:HOME|%USERPROFILE%)(?=$|[\\/])/i, () => home)
    path = path.replace(/^(?:\$PWD|\$\{PWD\}|\$\(pwd\)|%CD%)(?=$|[\\/])/i, () => input.folder)
    if (/^~|[$`%]\w|\$[({]/.test(path)) return undefined
    // Git Bash on Windows writes C:\ as /c/.
    if (windows) path = path.replace(/^\/([A-Za-z])(?=\/|$)/, "$1:/")
    const absolute = windows ? /^(?:[A-Za-z]:[\\/]|[\\/]{2})/.test(path) : path.startsWith("/")
    if (!absolute && input.lost) return undefined
    return rules.resolve(input.folder, path)
  }

  const judge = (written: string): Where => {
    // `photos/$i.jpg` is some file in photos, as `photos/*.jpg` is.
    const target = (
      input.strict ||
      !/^[^$`%]*[\\/][^$`%]*\$(?:\w|\{\w+\})/.test(written.replace(/^["']?(?:\$\{?HOME\}?|\$\{?PWD\}?)/, "~"))
        ? written
        : written.replace(/(?!^)\$(?:\w+|\{\w+\})/g, (name) => (/HOME|PWD/.test(name) ? name : "*"))
    )
      // `${HOME}` is one name, not a brace that stands for several files.
      .replace(/\$\{(?:HOME|PWD)\}/gi, (name) => name.replace(/[{}]/g, ""))
    // What stands before the first star is where it happens.
    const fixed = target.replace(/[*?[{].*$/s, "")
    const cut =
      fixed === target ? target : fixed.slice(0, Math.max(fixed.lastIndexOf("/"), fixed.lastIndexOf("\\")) + 1) || "."
    const named = resolve(cut)
    if (named === undefined)
      return { sort: KEY.test(slash(target)) ? "key" : "unknown", path: target, exists: undefined, whole: false }
    const path = input.real?.(named) ?? named
    const exists = input.exists(path)
    const text = `/${slash(path).replace(/^\//, "")}`
    const starred = fixed !== target
    // The folders and the name a wildcard is written as, after the part that is fixed.
    const rest = starred ? (cut === "." ? target : target.slice(cut.length)).split(/[\\/]/).filter(Boolean) : []
    // A wildcard reaches a settings folder only if it has a folder for each step down to it; `**` stands for any.
    const reaches = (folder: string) => {
      const [from, to] = [same(path).replace(/\/$/, ""), same(folder).replace(/\/$/, "")]
      if (to === from) return true
      // A wildcard or brace inside the settings folder can climb back up to it with `..`.
      if (within(from, to)) return rest.some((part) => part.includes(".."))
      if (!to.startsWith(`${from}/`)) return false
      return rest.includes("**") || rest.length > to.slice(from.length + 1).split("/").length
    }
    // `*` is all of it, `*.txt` a part.
    const all = !starred || /(?:^|[\\/])(?:\*+|\.\*|\*\.\*|\{\*,\.\*\})$/.test(target)
    const whole =
      all &&
      ([...input.roots, input.home].some((root) => root !== undefined && within(root, path)) ||
        rules.parse(path).root === path)
    const sort = ((): Sort => {
      if (KEY.test(text) || (named !== path && KEY.test(slash(named)))) return "key"
      const { vault } = input
      if (vault?.folder !== undefined && within(path, vault.folder)) return "key"
      if (
        vault?.files !== undefined &&
        (starred
          ? same(path) === same(vault.files)
          : same(rules.dirname(path)) === same(vault.files) && /\.\w+$/.test(path))
      )
        return "key"
      // A brace may stand for a name or a folder, so its list is never built: what can reach the settings is a key.
      if (starred && target.includes("{") && input.own.some(reaches)) return "key"
      // The engine's own password lies beside its settings, `service.json` or `service-<channel>.json`.
      if (
        input.own.some((folder) =>
          starred
            ? reaches(folder) && service(rules.basename(target))
            : same(rules.dirname(path)) === same(folder).replace(/\/$/, "") && SERVICE_FILE.test(rules.basename(path)),
        )
      )
        return "key"
      if (RULES.test(text) || input.own.some((folder) => within(path, folder))) return "rules"
      if (STARTUP.test(text)) return "startup"
      if (input.roots.some((root) => within(path, root) && !(input.home !== undefined && within(input.home, root))))
        return "inside"
      if (input.scratch !== undefined && within(path, input.scratch) && same(path) !== same(input.scratch))
        return "scratch"
      if (SYSTEM.test(slash(path))) return "system"
      return "outside"
    })()
    return { sort, path, exists, whole }
  }

  return {
    folder: input.folder,
    ...(input.scratch === undefined ? {} : { scratch: input.scratch }),
    resolve,
    judge,
    holds: (path) => input.roots.some((root) => within(path, root)),
    strict: () => make({ ...input, strict: true }),
    enter: (target) => {
      const next = target === undefined ? input.home : target === "-" ? undefined : resolve(target)
      return make({ ...input, folder: next ?? input.folder, lost: next === undefined })
    },
  }
}

/** The computer's folder for throwaway files, unless the chat itself lives in it. */
export function scratch(roots: readonly string[], real: (path: string) => string = (path) => path) {
  const folder = real(os.tmpdir())
  return roots.some((root) => root === folder || root.startsWith(folder + nodePath.sep)) ? undefined : folder
}
