/**
 * The connector's gate for relayed requests: what a signed-in phone may reach on this computer. The cloud relay keeps
 * the same list (rhobear-builds cloud/src/relay machineScopeAllowed), and both repos pin the sha256 of
 * `JSON.stringify(routes)`, so the two gates cannot drift apart. The cloud's check is defence in depth; this one is the
 * real gate, because it also sees what the cloud cannot (where uploads land).
 *
 * `:name` is one path segment, a trailing `/*` is the rest of the path, ANY is every method, the query is ignored.
 * Terminals, shells, pairing, credentials, integrations, config, push, MCP, jobs and machine-wide files stay local-only.
 */
import path from "node:path"

export type RemoteRoute = readonly [method: string, pattern: string]

export const REMOTE_ROUTES: readonly RemoteRoute[] = [
  ["ANY", "/v1/sessions"],
  ["ANY", "/v1/sessions/*"],
  ["GET", "/v1/health"],
  ["GET", "/v1/capabilities"],

  ["GET", "/api/info"],
  ["GET", "/api/location"],
  ["GET", "/api/event"],

  ["GET", "/api/session"],
  ["POST", "/api/session"],
  ["GET", "/api/session/active"],
  ["GET", "/api/session/:sessionID"],
  ["PATCH", "/api/session/:sessionID"],
  ["DELETE", "/api/session/:sessionID"],
  ["GET", "/api/session/:sessionID/message"],
  ["GET", "/api/session/:sessionID/message/:messageID"],
  ["POST", "/api/session/:sessionID/prompt"],
  ["POST", "/api/session/:sessionID/interrupt"],
  ["POST", "/api/session/:sessionID/compact"],
  ["POST", "/api/session/:sessionID/fork"],
  ["POST", "/api/session/:sessionID/model"],
  ["POST", "/api/session/:sessionID/agent"],
  ["POST", "/api/session/:sessionID/command"],
  ["POST", "/api/session/:sessionID/background"],
  ["POST", "/api/session/:sessionID/generate"],
  ["POST", "/api/session/:sessionID/view"],
  ["POST", "/api/session/:sessionID/move"],
  ["POST", "/api/session/:sessionID/revert/stage"],
  ["POST", "/api/session/:sessionID/revert/commit"],
  ["DELETE", "/api/session/:sessionID/revert"],
  ["GET", "/api/session/:sessionID/inbox"],
  ["PATCH", "/api/session/:sessionID/inbox/:inboxID"],
  ["DELETE", "/api/session/:sessionID/inbox/:inboxID"],
  ["GET", "/api/session/:sessionID/permission"],
  ["GET", "/api/session/:sessionID/permission/:requestID"],
  ["POST", "/api/session/:sessionID/permission/:requestID/reply"],
  ["GET", "/api/session/:sessionID/form"],
  ["GET", "/api/session/:sessionID/form/:formID"],
  ["POST", "/api/session/:sessionID/form/:formID/reply"],
  ["DELETE", "/api/session/:sessionID/form/:formID"],
  ["GET", "/api/permission/request"],
  ["GET", "/api/form"],
  ["POST", "/api/experimental/session/:sessionID/wait"],
  ["GET", "/api/experimental/session/:sessionID/export"],

  ["GET", "/api/model"],
  ["GET", "/api/model/default"],
  ["GET", "/api/agent"],
  ["GET", "/api/command"],
  ["GET", "/api/project"],

  ["GET", "/api/fs/read/*"],
  ["GET", "/api/fs/list"],
  ["GET", "/api/fs/find"],
  ["POST", "/api/experimental/fs/write"],
  ["GET", "/api/experimental/media/:hash"],

  ["GET", "/api/experimental/voice/models"],
  ["POST", "/api/experimental/voice/session"],
]

/** sha256 of `JSON.stringify(REMOTE_ROUTES)`; the cloud pins the same value. Change both together. */
export const REMOTE_ROUTES_SHA256 = "ad1ef3fefb2b2e4ce9f1744ebd597ecc354a099eadba7f72ed7162c523bc5206"

/** A segment the phone sent for a :name or /* part: never empty, never a walk up, never a hidden slash. */
function safeSegment(raw: string) {
  if (!raw) return false
  let value: string
  try { value = decodeURIComponent(raw) } catch { return false }
  return value !== "." && value !== ".." && !value.includes("/") && !value.includes("\\")
}

function matches(pattern: string, pathname: string) {
  const want = pattern.split("/")
  const got = pathname.split("/")
  for (let index = 0; index < want.length; index++) {
    const part = want[index]
    if (part === "*" && index === want.length - 1) return got.length > index && got.slice(index).every(safeSegment)
    if (index >= got.length) return false
    if (part.startsWith(":")) {
      if (!safeSegment(got[index])) return false
    } else if (part !== got[index]) return false
  }
  return got.length === want.length
}

/** Whether a relayed request may reach this computer. `pathname` is the raw path, without its query. */
export function remoteRouteAllowed(method: string, pathname: string) {
  if (!pathname.startsWith("/") || pathname.includes("\\")) return false
  const verb = method.toUpperCase()
  return REMOTE_ROUTES.some(([allowed, pattern]) => (allowed === "ANY" || allowed === verb) && matches(pattern, pathname))
}

const forward = (path: string) => path.replace(/\\/g, "/")

/**
 * The upload route writes anywhere on the computer, so a relayed write must land in the server's own uploads folder,
 * `<info.paths.tmp>/uploads/<id>/<name>`, which is where the phone app puts attachments.
 */
export function uploadAllowed(path: string | undefined | null, tmp: string) {
  if (!path || !tmp) return false
  const target = forward(path)
  if (!target.startsWith("/") && !/^[A-Za-z]:\//.test(target)) return false
  const rest = target.replace(/^[A-Za-z]:/, "").split("/").slice(1)
  if (rest.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\0"))) return false
  const folder = `${forward(tmp).replace(/\/+$/, "")}/uploads/`
  return target.startsWith(folder) && target.length > folder.length
}

/** A Windows path (drive letter) is judged with Windows rules wherever this runs; anything else with POSIX rules. */
const rules = (value: string) => (/^[A-Za-z]:[\\/]/.test(value) ? path.win32 : path.posix)

const inside = (dir: string, root: string) => {
  const relative = rules(root).relative(root, dir)
  return relative === "" || (!relative.startsWith("..") && !rules(root).isAbsolute(relative))
}

/**
 * Whether a relayed request may work in `dir`: inside one of this computer's projects (their roots and worktrees) or
 * the uploads folder. A filesystem root, the home folder and anything above it are never roots, even when a project
 * was opened there, so the phone never reaches ~/.ssh and the like. Callers pass real paths (symlinks resolved).
 */
export function directoryAllowed(dir: string, roots: readonly string[], options: { home: string; uploads?: string }) {
  if (!dir || !rules(dir).isAbsolute(dir) || dir.includes("\0")) return false
  const target = rules(dir).resolve(dir)
  if (options.uploads && inside(target, rules(options.uploads).resolve(options.uploads))) return true
  const home = rules(options.home).resolve(options.home)
  return roots.some((raw) => {
    if (!raw || !rules(raw).isAbsolute(raw) || rules(raw) !== rules(dir)) return false
    const root = rules(raw).resolve(raw)
    if (rules(root).parse(root).root === root || inside(home, root)) return false
    return inside(target, root)
  })
}

