import type { OrbLook } from "./shared"

type Look = Pick<OrbLook, "phase" | "level" | "label">

/** What the one orb shows when several windows have something to show: the one talked to, or else the first, until it is quiet. */
export function createLook<Window>(show: (look: OrbLook) => void, label = "Rho") {
  let look: OrbLook = { phase: "idle", level: 0, visible: true, label }
  let owner: Window | undefined

  const set = (next: Look) => {
    look = { ...next, visible: true }
    show(look)
  }

  return {
    current: () => look,
    /** The person pressed the orb, meaning this window. */
    talk: (win: Window) => void (owner = win),
    from(win: Window, next: Look) {
      if (owner !== undefined && owner !== win) return
      owner = next.phase === "idle" ? undefined : win
      set(next)
    },
    closed(win: Window) {
      if (owner !== win) return
      owner = undefined
      set({ label, phase: "idle", level: 0 })
    },
  }
}
