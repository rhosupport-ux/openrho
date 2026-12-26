/** Grey shapes use the chat list's own timing, on computers and phones alike. */
import { prefersReducedMotion } from "@openrho/ui/motion"
import { createEffect, createSignal, on, onCleanup, type Accessor } from "solid-js"

/** Nothing shows for this long, so a fast answer never flashes grey shapes (the chat list's placeholder delay). */
export const LOADING_QUIET_MS = 250

/** The shapes arrive over this long once the wait passes (the chat list's reveal). */
export const LOADING_IN_MS = 200

/** They leave over this long once the content is there (the chat list's skeleton fade). */
export const LOADING_OUT_MS = 150

/** One light sweep across them, in the reading direction (the chat list's skeleton sweep). */
export const LOADING_SWEEP_MS = 1_800

/** What the shapes are doing. `waiting` holds their room but draws nothing; `leaving` is the fade out. */
export type LoadingPhase = "idle" | "waiting" | "shown" | "leaving"

export type LoadingEvent =
  | { readonly type: "show" }
  | { readonly type: "hide" }
  | { readonly type: "quiet.elapsed" }
  | { readonly type: "exit.ended" }

export function createLoadingPhase(visible: boolean): LoadingPhase {
  return visible ? "waiting" : "idle"
}

export function transitionLoading(phase: LoadingPhase, event: LoadingEvent): LoadingPhase {
  if (event.type === "show") {
    if (phase === "shown" || phase === "waiting") return phase

    return "waiting"
  }

  if (event.type === "hide") {
    if (phase === "shown") return "leaving"

    if (phase === "waiting") return "idle"

    return phase
  }

  if (event.type === "quiet.elapsed") return phase === "waiting" ? "shown" : phase

  return phase === "leaving" ? "idle" : phase
}

/** The shapes hold their room: waiting, shown, or fading out. */
export function selectLoadingPresent(phase: LoadingPhase) {
  return phase !== "idle"
}

/** The shapes are at full strength. */
export function selectLoadingShown(phase: LoadingPhase) {
  return phase === "shown"
}

/** Runs the phases for a part: the quiet wait, then the fade out. Reduced motion still waits, but does not linger. */
export function createLoadingPresence(visible: Accessor<boolean>) {
  const [phase, setPhase] = createSignal<LoadingPhase>(createLoadingPhase(visible()))
  let timer: ReturnType<typeof setTimeout> | undefined

  const dispatch = (event: LoadingEvent) => setPhase((current) => transitionLoading(current, event))

  createEffect(() => dispatch(visible() ? { type: "show" } : { type: "hide" }))

  createEffect(
    on(phase, (current) => {
      clearTimeout(timer)
      timer = undefined

      if (current === "waiting") timer = setTimeout(() => dispatch({ type: "quiet.elapsed" }), LOADING_QUIET_MS)

      if (current !== "leaving") return

      if (prefersReducedMotion()) return dispatch({ type: "exit.ended" })
      timer = setTimeout(() => dispatch({ type: "exit.ended" }), LOADING_OUT_MS)
    }),
  )

  onCleanup(() => clearTimeout(timer))

  return {
    present: () => selectLoadingPresent(phase()),
    shown: () => selectLoadingShown(phase()),
  }
}
