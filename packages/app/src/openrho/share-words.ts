/**
 * Sharing a page by a link is off: our cloud keeps no pages open yet. Then nothing in the app speaks of it, and the
 * cloud is not asked. The word of the owner turns it on, here and on the server together.
 */
export const SHARING: boolean = false

/** Why a page was not shared, as core names it, plus the one failure only the sheet can see. */
export type ShareReason =
  | "413"
  | "409"
  | "422"
  | "pictures"
  | "takenDown"
  | "blocked"
  | "room"
  | "slow"
  | "503"
  | "offline"
  | "failed"
  | "unread"
  | "notHtml"
  | "imports"

export type ShareProblem = ShareReason | "takeBackFailed"

/**
 * The one sentence for each answer. Every answer has its own key: a person can tell "too big" from "the safety check
 * said no", and a failed take-back from a failed share.
 */
export function shareProblemKey(reason: ShareProblem): string {
  if (reason === "413") return "openrho.made.share.tooBig"
  if (reason === "409") return "openrho.made.share.full"
  if (reason === "422") return "openrho.made.share.refused"
  if (reason === "pictures") return "openrho.made.share.pictures"
  if (reason === "takenDown") return "openrho.made.share.takenDown"
  if (reason === "blocked") return "openrho.made.share.blocked"
  if (reason === "room") return "openrho.made.share.room"
  if (reason === "slow") return "openrho.made.share.slow"
  if (reason === "503") return "openrho.made.share.off"
  if (reason === "offline") return "openrho.made.share.offline"
  if (reason === "unread") return "openrho.made.share.unread"
  if (reason === "notHtml") return "openrho.made.share.notHtml"
  if (reason === "imports") return "openrho.made.share.imports"
  if (reason === "takeBackFailed") return "openrho.made.share.notTaken"
  return "openrho.made.share.failed"
}
