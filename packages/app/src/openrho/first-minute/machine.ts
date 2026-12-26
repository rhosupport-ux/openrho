import type { Step } from "./model"

export type Page = "welcome" | Step | "sign-in" | "credit" | "gpt" | "key" | "local"

type Save = { type: "idle" } | { type: "saving"; attempt: number } | { type: "failed"; attempt: number }

export type FirstMinuteState = {
  page: Page
  history: readonly Page[]
  signedIn: boolean
  model?: { name: string }
  save: Save
}

export type FirstMinuteEvent =
  | { type: "show" }
  | { type: "skip" }
  | { type: "go"; page: Page }
  | { type: "back" }
  | { type: "account.ready" }
  | { type: "model.ready"; name: string; next: Page }
  | { type: "save.started"; attempt: number }
  | { type: "save.succeeded"; attempt: number }
  | { type: "save.failed"; attempt: number }

export const createFirstMinuteState = (): FirstMinuteState => ({
  page: "welcome",
  history: [],
  signedIn: false,
  save: { type: "idle" },
})

const go = (state: FirstMinuteState, page: Page): FirstMinuteState => ({
  ...state,
  page,
  history: state.page === page ? state.history : [...state.history, state.page],
})

/** Navigation and save phases only. Server calls and timers stay in the component driver. */
export function transitionFirstMinute(state: FirstMinuteState, event: FirstMinuteEvent): FirstMinuteState {
  if (event.type === "show") return state.page === "welcome" ? go(state, "work") : state

  if (event.type === "skip") {
    if (
      state.page === "welcome" ||
      state.page === "work" ||
      state.page === "capabilities" ||
      state.page === "models" ||
      state.page === "privacy" ||
      state.page === "hands" ||
      state.page === "home"
    )
      return go(state, "start")

    return state
  }

  if (event.type === "go") return state.page === event.page ? state : go(state, event.page)

  if (event.type === "back") {
    const page = state.history.at(-1)

    return page ? { ...state, page, history: state.history.slice(0, -1) } : state
  }

  if (event.type === "account.ready") return { ...go(state, "start"), signedIn: true }

  if (event.type === "model.ready") return { ...go(state, event.next), model: { name: event.name } }

  if (event.type === "save.started") return { ...state, save: { type: "saving", attempt: event.attempt } }

  if (event.type === "save.failed") {
    return state.save.type === "saving" && state.save.attempt === event.attempt
      ? { ...state, save: { type: "failed", attempt: event.attempt } }
      : state
  }

  if (state.save.type === "saving" && state.save.attempt === event.attempt) return { ...state, save: { type: "idle" } }

  return state
}
