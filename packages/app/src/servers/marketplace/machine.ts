import type { ServerOffer } from "./catalog"

export type CatalogState =
  | { type: "idle" }
  | { type: "loading"; attempt: number; slow: boolean }
  | { type: "error" | "offline"; attempt: number }
  | { type: "ready"; attempt: number; rows: ServerOffer[]; partial: boolean }
  | { type: "disposed" }

export type CatalogEvent =
  | { type: "load" }
  | { type: "offline" }
  | { type: "slow"; attempt: number }
  | { type: "loaded"; attempt: number; rows: ServerOffer[]; partial: boolean }
  | { type: "failed"; attempt: number }
  | { type: "disposed" }

export function transitionCatalog(state: CatalogState, event: CatalogEvent): CatalogState {
  if (state.type === "disposed") return state

  if (event.type === "disposed") return { type: "disposed" }

  if (event.type === "load")
    return state.type === "loading"
      ? state
      : { type: "loading", attempt: state.type === "idle" ? 1 : state.attempt + 1, slow: false }

  if (event.type === "offline") return { type: "offline", attempt: state.type === "idle" ? 0 : state.attempt }

  if (state.type !== "loading" || event.attempt !== state.attempt) return state

  if (event.type === "slow") return { ...state, slow: true }

  if (event.type === "loaded")
    return { type: "ready", attempt: state.attempt, rows: event.rows, partial: event.partial }

  return { type: "error", attempt: state.attempt }
}
