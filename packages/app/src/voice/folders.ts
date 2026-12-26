import { containsDirectory } from "@openrho/util/path"

// The names packages/core/src/guard/place.ts hides from the guard. The app may not import core, so this is that
// list's shape: the app's own copy, and every .env name is refused, example files included.
const NAMES =
  /(?:^|\/)(?:\.env[^/]*|\.netrc|_netrc|\.pgpass|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?!\.pub)[\w.-]*|[^/]+\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk)|credentials[^/]*|service-account[^/]*\.json|auth\.json|login data|cookies|key4\.db|logins\.json|wallet\.dat)$/i

const PLACES =
  /\/\.ssh\/(?!known_hosts$|config$|[^/]+\.pub$)|\/\.aws\/(?:credentials|sso)|\/\.gnupg\/|\/\.kube\/config|\/\.docker\/config\.json|\/gcloud\/(?:credentials|application_default)|\/(?:keychains|1password|bitwarden|keepass)\b|\/etc\/(?:shadow|sudoers|ssl\/private)|\/microsoft\/(?:credentials|protect|vault)\/|^\/proc\/[^/]+\/(?:environ|mem|fd)|\/System32\/config\/(?:SAM|SYSTEM|SECURITY)$/i

const windowsPath = (value: string) => value[1] === ":" || value.startsWith("\\\\")

/** A drive (`C:/`), a share (`//server/share/`), the root (`/`), or nothing when the path is relative. */
function rootOf(value: string) {
  const drive = /^[A-Za-z]:\//.exec(value)

  if (drive) return drive[0]

  if (value.startsWith("//")) {
    const [server, share] = value.slice(2).split("/")

    return server && share ? `//${server}/${share}/` : "//"
  }

  return value.startsWith("/") ? "/" : ""
}

/** A path made absolute by its own root, with `.` and `..` resolved and no part ever leaving the root. */
function clean(value: string) {
  const root = rootOf(value)
  const parts: string[] = []

  for (const part of value.slice(root.length).split("/")) {
    if (!part || part === ".") continue

    if (part === "..") {
      parts.pop()
      continue
    }

    parts.push(part)
  }

  const rest = parts.join("/")

  if (!root) return rest

  if (!rest) return root

  return root.endsWith("/") ? root + rest : `${root}/${rest}`
}

function resolve(path: string, folder: string) {
  const windows = windowsPath(path) || windowsPath(folder)
  const value = windows ? path.replaceAll("\\", "/") : path
  const base = windows ? folder.replaceAll("\\", "/") : folder

  if (rootOf(value)) return clean(value)

  return clean(`${base.replace(/\/+$/, "")}/${value}`)
}

/**
 * The chosen folder that holds this path, with the path made absolute and clean, or undefined. The one check every
 * file the talk touches passes: whole path parts, so `/a/bc` is not in `/a/b`, and Windows drives without case.
 */
export function within(path: string, folders: readonly string[]) {
  const wanted = path.trim()

  if (!wanted) return

  for (const folder of folders) {
    if (!folder.trim()) continue

    const candidate = resolve(wanted, folder)

    if (containsDirectory(folder, candidate)) return { folder, path: candidate }
  }
}

/** A key, password or sign-in file: never read, whatever folder was chosen. */
export function secret(path: string) {
  // Windows opens `server.pem.`, `server.pem ` and `server.pem::$DATA` as server.pem, so each part is read that way.
  const value = path
    .replaceAll("\\", "/")
    .split("/")
    .map((part, index) =>
      index === 0 && /^[A-Za-z]:$/.test(part) ? part : part.replace(/:.*$/, "").replace(/[. ]+$/, ""),
    )
    .join("/")

  if (/^id_[^/]+\.pub$/i.test(value.split("/").at(-1) ?? "")) return false

  return NAMES.test(value) || PLACES.test(value)
}

/** A path the engine listed inside a folder, made whole. The engine may already answer with an absolute one. */
export function joined(folder: string, path: string) {
  if (rootOf(path) || /^[A-Za-z]:[\\/]/.test(path)) return path

  const base = folder.replace(/[\\/]+$/, "")

  return `${base}${folder.includes("\\") ? "\\" : "/"}${path.replace(/^[\\/]+/, "")}`
}
