/**
 * Quitting while OpenRho is kept ready for the phone: the person is told what it means and can keep it in the tray
 * instead. `asking` while the dialog is open; `leaving` once they chose to quit, so the quit that follows goes through.
 */
export type State = { readonly status: "idle" } | { readonly status: "asking" } | { readonly status: "leaving" }

export type Event =
  | { readonly type: "quit.requested"; readonly ready: boolean }
  | { readonly type: "answered"; readonly choice: "quit" | "keep" }
  /** The person opened the app again while the dialog was up. */
  | { readonly type: "app.started-again" }

export type Command = { readonly type: "ask" | "quit" | "close-windows" | "dismiss" }

/** `holdsQuit`: the quit that raised the event does not happen now. */
export type Transition = { readonly state: State; readonly holdsQuit: boolean; readonly commands: readonly Command[] }

export const initialState: State = { status: "idle" }

export function transition(state: State, event: Event): Transition {
  if (event.type === "quit.requested") {
    if (state.status === "asking") return { state, holdsQuit: true, commands: [] }

    if (state.status === "leaving" || !event.ready) return { state, holdsQuit: false, commands: [] }

    return { state: { status: "asking" }, holdsQuit: true, commands: [{ type: "ask" }] }
  }

  if (state.status !== "asking") return { state, holdsQuit: false, commands: [] }

  if (event.type === "app.started-again")
    return { state: initialState, holdsQuit: false, commands: [{ type: "dismiss" }] }

  return event.choice === "quit"
    ? { state: { status: "leaving" }, holdsQuit: false, commands: [{ type: "quit" }] }
    : { state: initialState, holdsQuit: false, commands: [{ type: "close-windows" }] }
}
