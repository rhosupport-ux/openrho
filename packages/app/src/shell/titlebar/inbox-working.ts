import type { SessionInfo } from "@openrho/client/promise"

type SessionTime = { time: { busy?: number; idle?: number } }

/**
 * When the session's current run started. Undefined while the client still holds an earlier run's start (it ended at
 * `time.idle`, after `time.busy`) or the server does not record `time.busy`.
 */
export function workingSince(session: SessionTime) {
  const { busy, idle } = session.time

  if (busy === undefined || (idle !== undefined && idle > busy)) return undefined

  return busy
}

/**
 * Whether a session that is not running may still wait for the person: its run has no end yet, or it ended while a
 * command or a helper goes on in the background, which can ask as well. The engine's list leaves open questions out.
 */
export function mayWait(session: SessionTime & Pick<SessionInfo, "state">) {
  return workingSince(session) !== undefined || goesOn(session.state)
}

/** The engine listed it as at work, or as waiting for its helper. */
export function goesOn(state: SessionInfo["state"]) {
  return state?.name === "works" || (state?.name === "sleeps" && state.reason === "agent")
}

/** Earliest run start first, so a session that starts working joins the end. Runs with no known start go last. */
export function compareWorking(a: { key: string; session: SessionTime }, b: { key: string; session: SessionTime }) {
  const start = (workingSince(a.session) ?? Infinity) - (workingSince(b.session) ?? Infinity)

  if (start) return start

  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
}
