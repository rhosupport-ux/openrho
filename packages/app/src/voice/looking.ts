import { createSignal } from "solid-js"

// What a talk may see besides OpenRho: one window the person picked, until they stop it or the talk ends. Nothing is
// taken before the pick, and never a whole screen, so another window's password or private page cannot come along.

export type Shareable = { readonly id: string; readonly name: string; readonly thumbnail: Uint8Array }

/** `name` is the window's title when the picture was taken: another page may stand in it by now. */
export type Shot = { readonly data: Uint8Array; readonly mime: "image/jpeg"; readonly name: string }

export type WindowSource = {
  list: () => Promise<{ readonly allowed: boolean; readonly windows: readonly Shareable[] }>
  capture: (id: string) => Promise<Shot | null>
}

type Question = { readonly windows: readonly Shareable[]; readonly answer: (window: Shareable | null) => void }

const [seen, setSeen] = createSignal<{ readonly id: string; readonly name: string }>()

const [asking, setAsking] = createSignal<Question>()

// The computer will not show windows to us yet; the person is told where that is changed.
const [blocked, setBlocked] = createSignal(false)

export { asking, blocked, seen }

/** Off in one press: an open question is answered no, and the picked window is forgotten. */
export function stopLooking() {
  asking()?.answer(null)
  setBlocked(false)
  setSeen(undefined)
}

function ask(windows: readonly Shareable[], signal: AbortSignal) {
  asking()?.answer(null)

  return new Promise<Shareable | null>((resolve) => {
    const answer = (window: Shareable | null) => {
      signal.removeEventListener("abort", refuse)
      setAsking(undefined)
      resolve(window)
    }

    const refuse = () => answer(null)
    signal.addEventListener("abort", refuse, { once: true })
    setAsking({ windows, answer })
  })
}

/**
 * A picture of the picked window, asking for the pick first. `asked` hears that the question is up: it is only on the
 * screen, and the person who says "look at this" is often in another window.
 */
export async function lookAtWindow(source: WindowSource, signal: AbortSignal, asked?: () => void) {
  if (!seen()) {
    const found = await source.list().catch(() => undefined)
    signal.throwIfAborted()

    if (found && !found.allowed) {
      setBlocked(true)

      return "blocked"
    }

    if (!found?.windows.length) return "unavailable"
    const answered = ask(found.windows, signal)
    asked?.()
    const picked = await answered

    if (!picked) return "refused"
    setSeen({ id: picked.id, name: picked.name })
  }

  const window = seen()

  if (!window) return "refused"
  const shot = await source.capture(window.id).catch(() => null)

  // Stopped while the picture was taken: it goes nowhere.
  if (seen()?.id !== window.id) return "refused"

  if (!shot) {
    setSeen(undefined)

    return "unavailable"
  }

  setSeen({ id: window.id, name: shot.name })

  return shot
}
