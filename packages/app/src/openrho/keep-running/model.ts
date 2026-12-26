import type {
  ExperimentalRhobearKeepRunningListOutput,
  ExperimentalRhobearKeepRunningServersOutput,
} from "@openrho/client/promise"

export type Moved = ExperimentalRhobearKeepRunningListOutput[number]
export type KeepServer = NonNullable<ExperimentalRhobearKeepRunningServersOutput>[number]

/**
 * Where a chat works. `nobody`: it left here and the server did not say that it runs there, so it stands still until
 * the line is back or the person decides.
 */
export type Place = "here" | "going" | "there" | "coming" | "nobody"

export function placeOf(moved: Moved | undefined): Place {
  if (!moved || moved.step === "home") return moved?.want === "go" ? "going" : "here"
  if (moved.step === "held") return "going"
  if (moved.step === "there") return moved.want === "back" ? "coming" : "there"
  // Handed over, or stopped there and not here yet.
  if (moved.error || moved.stopped) return "nobody"
  return moved.step === "handed" ? "going" : "coming"
}

export const onTheWay = (moved: Moved) => {
  const place = placeOf(moved)

  return place === "going" || place === "coming" || place === "nobody"
}

/** Whether something came back that the person has to know of; a file or commit that simply came is none. */
export function toLookAt(brought: Moved["brought"]) {
  if (!brought) return false
  const { beside, refused, unfit, removed, stayed, paused, branches, lost, branch } = brought

  return !!lost || !!branch || [beside, refused, unfit, removed, stayed, paused, branches].some((all) => all.length > 0)
}

/** The account's door to a computer, as this window lists it. */
export const computerKey = (id: string) => `computers:${id}`

/** It waits for what still works, so it has not left yet: its answer can be stopped, and it can stay where it is. */
export const waits = (moved: Moved) =>
  !!moved.busy?.length &&
  ((moved.step === "home" && moved.want === "go") || (moved.step === "there" && moved.want === "back"))

/**
 * What stands in place of the message box: `standing` where nothing can be written now, `old` over the copy a chat left
 * on a server when it went home, and nothing where it works. `waiting` stands above the box, which stays.
 */
export function dockOf(moved: Moved | undefined, server: string, own: string | undefined) {
  if (!moved) return
  const place = placeOf(moved)

  if (server === own) {
    if (place === "here") return
    return moved.step === "home" && waits(moved) ? ("waiting" as const) : ("standing" as const)
  }
  if (server !== computerKey(moved.machine.id) || place === "there") return
  if (moved.step === "there" && waits(moved)) return "waiting" as const
  return place === "here" ? ("old" as const) : ("standing" as const)
}

type Row = { readonly server: string; readonly session: { readonly id: string } }

/**
 * A chat that moved stands in two places: the one it works in is shown, the other is the copy that waits. While it is
 * on its way the one here is shown, because here it can be followed.
 */
export function hiddenCopy(rows: readonly Row[], moves: readonly Moved[]) {
  const listed = new Set(rows.map((row) => `${row.server} ${row.session.id}`))
  const by = new Map(moves.map((moved) => [moved.sessionID as string, moved]))

  return (row: Row) => {
    const moved = by.get(row.session.id)

    if (!moved) return false
    const away = row.server.startsWith("computers:")

    if (placeOf(moved) !== "there") return away
    // The server's row takes the place only once it is here to be pressed.
    return !away && listed.has(`${computerKey(moved.machine.id)} ${row.session.id}`)
  }
}

export const percent = (bytes: Moved["bytes"]) =>
  bytes && bytes.all > 0 ? Math.min(100, Math.floor((bytes.done / bytes.all) * 100)) : undefined

/** The words for what a chat waits for before it can go. */
export const BUSY = ["working", "messages", "background", "timer"] as const

export const busyKey = (what: string) => `openrho.keep.busy.${BUSY.find((item) => item === what) ?? "working"}` as const

const WISH = "openrho.keep.wish"
const WISH_FOR_MS = 7 * 24 * 60 * 60_000

/** The chat a person wanted to keep running before there was a server for it; asked about again once there is one. */
export function wish(sessionID: string, now = Date.now()) {
  try {
    localStorage.setItem(WISH, JSON.stringify({ sessionID, at: now }))
  } catch {
    // Without storage the person starts again from the chat.
  }
}

export function wished(now = Date.now()): string | undefined {
  try {
    const found = JSON.parse(localStorage.getItem(WISH) ?? "null") as { sessionID?: unknown; at?: unknown } | null

    if (typeof found?.sessionID !== "string" || typeof found.at !== "number") return
    return now - found.at < WISH_FOR_MS ? found.sessionID : undefined
  } catch {
    return
  }
}

export function forgetWish() {
  try {
    localStorage.removeItem(WISH)
  } catch {
    // Nothing was kept then.
  }
}
