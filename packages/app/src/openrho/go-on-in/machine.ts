import type { GoOnProgram } from "./model"

/** What the first-start screen is doing now. Only what a person can see is a state of its own. */
export type State =
  | { readonly type: "asking"; readonly program: GoOnProgram }
  | { readonly type: "working"; readonly program: GoOnProgram; readonly step: "writing" | "starting" }
  | { readonly type: "done"; readonly program: GoOnProgram; readonly clipboard: boolean }
  | { readonly type: "failed"; readonly program: GoOnProgram; readonly message: string }

export type Event =
  | { readonly type: "confirm" }
  | { readonly type: "wrote" }
  | { readonly type: "started"; readonly clipboard: boolean }
  | { readonly type: "failed"; readonly message: string }

/** The one transition. An event that does not apply returns the same state object. */
export function transition(state: State, event: Event): State {
  if (event.type === "confirm") {
    if (state.type !== "asking" && state.type !== "failed") return state

    return { type: "working", program: state.program, step: "writing" }
  }

  if (event.type === "wrote") {
    if (state.type !== "working" || state.step !== "writing") return state

    return { type: "working", program: state.program, step: "starting" }
  }

  if (event.type === "started") {
    if (state.type !== "working") return state

    return { type: "done", program: state.program, clipboard: event.clipboard }
  }

  if (event.type === "failed") {
    if (state.type !== "asking" && state.type !== "working") return state

    return { type: "failed", program: state.program, message: event.message }
  }

  return state
}
