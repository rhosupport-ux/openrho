/**
 * The connector's gate for relayed requests: what a signed-in phone may reach on this computer. The cloud relay keeps
 * the same list (rhobear-builds cloud/src/relay machineScopeAllowed), and both repos pin the sha256 of
 * `JSON.stringify(routes)`, so the two gates cannot drift apart. The cloud's check is defence in depth; this one is the
 * real gate, because it also sees what the cloud cannot (where uploads land).
 *
 * `:name` is one path segment, a trailing `/*` is the rest of the path, ANY is every method, the query is ignored.
 * Terminals, shells, pairing, credentials, config, memory, jobs and machine-wide files stay local-only. Of push only this:
 * a phone puts its own notices on or takes them off, under the id its pairing gives it (key-door.ts `pushID`). The routes
 * under PHONE_ROUTES also ask which phone it is: nothing there installs, removes or gives back a key. The list is the
 * same for every computer, so keep-running refuses by itself on any but a rented server (keep-running/service.ts).
 */
import path from "node:path"
import { ownFolder } from "./chat-folder.js"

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
  ["GET", "/api/session/:sessionID/guard"],
  ["PUT", "/api/session/:sessionID/guard"],
  ["GET", "/api/session/:sessionID/form"],
  ["GET", "/api/session/:sessionID/form/:formID"],
  ["POST", "/api/session/:sessionID/form/:formID/reply"],
  ["DELETE", "/api/session/:sessionID/form/:formID"],
  ["GET", "/api/permission/request"],
  ["GET", "/api/guard"],
  ["GET", "/api/guard/grant"],
  ["DELETE", "/api/guard/grant/:grantID"],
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
  ["GET", "/api/experimental/voice/makers"],
  ["GET", "/api/experimental/voice/makers/:makerID/models"],
  ["GET", "/api/experimental/voice/makers/:makerID/voices"],
  ["POST", "/api/experimental/voice/speech"],
  ["POST", "/api/experimental/voice/transcription"],

  ["POST", "/api/experimental/key-door/start"],
  ["POST", "/api/experimental/key-door/offer"],
  ["GET", "/api/experimental/key-door/lock"],
  ["POST", "/api/experimental/key-door/send"],

  ["GET", "/api/integration"],
  ["GET", "/api/skill"],
  ["POST", "/api/experimental/skill/:skillID/turn"],
  ["GET", "/api/mcp"],
  ["POST", "/api/experimental/mcp/:server/connect"],
  ["POST", "/api/experimental/mcp/:server/disconnect"],
  ["GET", "/api/experimental/chat-connectors"],
  ["POST", "/api/experimental/chat-connectors"],
  ["PUT", "/api/experimental/mcp/:server/may"],
  ["GET", "/api/experimental/automation"],
  ["POST", "/api/experimental/automation/:automationID/pause"],
  ["POST", "/api/experimental/automation/:automationID/resume"],
  ["DELETE", "/api/experimental/automation/:automationID"],
  ["GET", "/api/vcs/pull-request"],
  ["GET", "/api/vcs/pushed"],
  ["PUT", "/api/experimental/push/device/:deviceID"],
  ["DELETE", "/api/experimental/push/device/:deviceID"],
  ["GET", "/api/question"],
  ["POST", "/api/question"],
  ["POST", "/api/question/:questionID/answer"],
  ["DELETE", "/api/question/:questionID"],

  ["POST", "/api/experimental/keep-running/:step"],
  ["PUT", "/api/experimental/keep-running/:move/piece/:sha256"],
  ["GET", "/api/experimental/keep-running/:move/piece/:sha256"],
]

/** Only for a phone the person let in with the six digits: being signed in to the account is not enough. */
const PHONE_ROUTES: readonly RemoteRoute[] = [
  ["GET", "/api/integration"],
  ["GET", "/api/skill"],
  ["POST", "/api/experimental/skill/:skillID/turn"],
  ["GET", "/api/mcp"],
  ["POST", "/api/experimental/mcp/:server/connect"],
  ["POST", "/api/experimental/mcp/:server/disconnect"],
  ["GET", "/api/experimental/chat-connectors"],
  ["POST", "/api/experimental/chat-connectors"],
  ["PUT", "/api/experimental/mcp/:server/may"],
  ["GET", "/api/experimental/automation"],
  ["POST", "/api/experimental/automation/:automationID/pause"],
  ["POST", "/api/experimental/automation/:automationID/resume"],
  ["DELETE", "/api/experimental/automation/:automationID"],
  ["GET", "/api/vcs/pull-request"],
  ["GET", "/api/vcs/pushed"],
  ["PUT", "/api/experimental/push/device/:deviceID"],
  ["DELETE", "/api/experimental/push/device/:deviceID"],
]

/**
 * All a phone reaches while only single chats are let in (`/remote-control`): those chats, and what it takes to read and
 * write in one. No new chat, no copy, no move, no deleting, and nothing that changes or lists the whole computer. No other
 * agent, which may be allowed more, and no typed command: its words can end up in a shell line of the config. A list of
 * what is open, so a route added above stays shut here until somebody opens it.
 */
export const CHAT_ROUTES: readonly RemoteRoute[] = [
  ["GET", "/v1/health"],
  ["GET", "/v1/capabilities"],
  ["GET", "/v1/sessions"],
  ["ANY", "/v1/sessions/*"],

  ["GET", "/api/info"],
  ["GET", "/api/location"],
  ["GET", "/api/event"],

  ["GET", "/api/session"],
  ["GET", "/api/session/active"],
  ["GET", "/api/session/:sessionID"],
  ["PATCH", "/api/session/:sessionID"],
  ["GET", "/api/session/:sessionID/message"],
  ["GET", "/api/session/:sessionID/message/:messageID"],
  ["POST", "/api/session/:sessionID/prompt"],
  ["POST", "/api/session/:sessionID/interrupt"],
  ["POST", "/api/session/:sessionID/compact"],
  ["POST", "/api/session/:sessionID/model"],
  ["POST", "/api/session/:sessionID/background"],
  ["POST", "/api/session/:sessionID/generate"],
  ["POST", "/api/session/:sessionID/view"],
  ["POST", "/api/session/:sessionID/revert/stage"],
  ["POST", "/api/session/:sessionID/revert/commit"],
  ["DELETE", "/api/session/:sessionID/revert"],
  ["GET", "/api/session/:sessionID/inbox"],
  ["PATCH", "/api/session/:sessionID/inbox/:inboxID"],
  ["DELETE", "/api/session/:sessionID/inbox/:inboxID"],
  ["GET", "/api/session/:sessionID/permission"],
  ["GET", "/api/session/:sessionID/permission/:requestID"],
  ["POST", "/api/session/:sessionID/permission/:requestID/reply"],
  ["GET", "/api/session/:sessionID/guard"],
  ["PUT", "/api/session/:sessionID/guard"],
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
  ["GET", "/api/experimental/voice/makers"],
  ["GET", "/api/experimental/voice/makers/:makerID/models"],
  ["GET", "/api/experimental/voice/makers/:makerID/voices"],
  ["POST", "/api/experimental/voice/speech"],
  ["POST", "/api/experimental/voice/transcription"],
]

/** sha256 of `JSON.stringify(REMOTE_ROUTES)`; the cloud pins the same value. Change both together. */
export const REMOTE_ROUTES_SHA256 = "59939a355b4228bdb111dcab883888c8a8b95371518786269be010bd52eaf307"

/** A segment the phone sent for a :name or /* part: never empty, never a walk up, never a hidden slash. */
function safeSegment(raw: string) {
  if (!raw) return false
  let value: string
  try {
    value = decodeURIComponent(raw)
  } catch {
    return false
  }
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
      // The router ends an address at ";", so what it reads would not be what was checked here.
      if (!safeSegment(got[index]) || got[index].includes(";")) return false
    } else if (part !== got[index]) return false
  }
  return got.length === want.length
}

/** Whether a relayed request may reach this computer. `pathname` is the raw path, without its query. */
export const remoteRouteAllowed = (method: string, pathname: string) => listed(REMOTE_ROUTES, method, pathname)

/** Whether it must also carry a let-in phone's proof. */
export const phoneRequired = (method: string, pathname: string) => listed(PHONE_ROUTES, method, pathname)

/** Whether it may be reached while only single chats are let in. */
export const chatRouteAllowed = (method: string, pathname: string) => listed(CHAT_ROUTES, method, pathname)

function listed(routes: readonly RemoteRoute[], method: string, pathname: string) {
  if (!pathname.startsWith("/") || pathname.includes("\\")) return false
  const verb = method.toUpperCase()
  return routes.some(([allowed, pattern]) => (allowed === "ANY" || allowed === verb) && matches(pattern, pathname))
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
  const rest = target
    .replace(/^[A-Za-z]:/, "")
    .split("/")
    .slice(1)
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

/**
 * Whether `dir` is exactly one chat's folder: directly inside `<home>/OpenRho/Chats` (chat-folder.ts, the engine's
 * own rule), never the folder of all chats or the home itself. Absolute, no walk out, no NUL, with Windows rules for
 * a Windows path. It does not touch the disk: a caller that has one passes the real path, and checks the way for links.
 */
export function chatFolderAllowed(dir: string, home: string) {
  if (!dir || !rules(dir).isAbsolute(dir) || dir.includes("\0")) return false
  return ownFolder(home, rules(dir).resolve(dir))
}
