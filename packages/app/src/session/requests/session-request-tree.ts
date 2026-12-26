import type { FormInfo, PermissionRequest, SessionInfo } from "@openrho/client/promise"
import type { Data } from "@openrho/client/solid"
import { goesOn } from "@/shell/titlebar/inbox-working"

function sessionTreeRequest<T>(
  session: SessionInfo[],
  request: Record<string, T[] | undefined> | ((sessionID: string) => T[] | undefined),
  sessionID?: string,
  include: (item: T) => boolean = () => true,
) {
  const ids = sessionTreeIDs(session, sessionID)

  if (!ids.length) return
  const list = (id: string) => (request instanceof Function ? request(id) : request[id])
  const id = ids.find((id) => list(id)?.some(include))

  if (!id) return

  return list(id)?.find(include)
}

export function sessionTreeIDs(session: SessionInfo[], sessionID?: string) {
  if (!sessionID) return []

  const map = session.reduce((acc, item) => {
    if (!item.parentID) return acc
    const list = acc.get(item.parentID)

    if (list) list.push(item.id)

    if (!list) acc.set(item.parentID, [item.id])

    return acc
  }, new Map<string, string[]>())

  const seen = new Set([sessionID])
  const ids = [sessionID]

  for (const id of ids) {
    const list = map.get(id)

    if (!list) continue

    for (const child of list) {
      if (seen.has(child)) continue
      seen.add(child)
      ids.push(child)
    }
  }

  return ids
}

// A pending permission or form belongs to a running Session, or to one whose run ended while its command goes on in the
// background, which the server's list says. Events keep loaded requests current, so other idle subagents are never read.
// One that still has cached requests is read too, so a reconnect clears requests answered while the client was offline.
export function sessionMayHoldRequests(data: Data, sessionID: string) {
  return (
    data.session.status(sessionID) === "running" ||
    goesOn(data.session.get(sessionID)?.state) ||
    !!data.session.permission.list(sessionID)?.length ||
    !!data.session.form.list(sessionID)?.length
  )
}

export function sessionPermissionRequest(
  session: SessionInfo[],
  request: Record<string, PermissionRequest[] | undefined> | ((sessionID: string) => PermissionRequest[] | undefined),
  sessionID?: string,
  include: (item: PermissionRequest) => boolean = () => true,
  shownID?: string,
) {
  // Keep the request already on screen while it is pending, so a later request in another session of the tree
  // cannot replace it and take the user's answer.
  if (shownID) {
    const list = (id: string) => (request instanceof Function ? request(id) : request[id])

    const shown = sessionTreeIDs(session, sessionID)
      .flatMap((id) => list(id) ?? [])
      .find((item) => item.id === shownID && include(item))

    if (shown) return shown
  }

  return sessionTreeRequest(session, request, sessionID, include)
}

/** The forms the docks above the message box answer. */
const answeredInDock = (item: FormInfo) =>
  item.metadata?.kind === "question" ||
  item.metadata?.kind === "websearch.provider" ||
  item.metadata?.kind === "rhobear-signin" ||
  item.metadata?.kind === "mcp-elicitation"

/** Also the forms with a card of their own in the chat: the work stands still until the person has answered. */
export const waitsForPerson = (item: FormInfo) =>
  answeredInDock(item) || item.metadata?.kind === "connect-app" || item.metadata?.kind === "env-secret"

export function sessionFormRequest(
  session: SessionInfo[],
  request: Record<string, FormInfo[] | undefined> | ((sessionID: string) => FormInfo[] | undefined),
  sessionID?: string,
  include: (item: FormInfo) => boolean = answeredInDock,
) {
  return sessionTreeRequest(session, request, sessionID, include)
}
