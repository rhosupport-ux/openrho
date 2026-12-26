import type { ToolOutput } from "./machine"

export type HouseRequest = {
  key: number
  delegationID: string
  instruction: string
  outputs: readonly ToolOutput[]
}

export type HouseTransportState =
  | { status: "idle" }
  | { status: "ready"; current?: HouseRequest; pending: readonly HouseRequest[] }
  | { status: "closed" }

export type HouseTransportEvent =
  | { type: "join" }
  | { type: "submit"; request: HouseRequest }
  | { type: "settled"; key: number }
  | { type: "close" }

export type HouseTransportEffect = { type: "respond"; request: HouseRequest }

export function createHouseTransportState(): HouseTransportState {
  return { status: "idle" }
}

export function transitionHouseTransport(
  state: HouseTransportState,
  event: HouseTransportEvent,
): { state: HouseTransportState; effects: HouseTransportEffect[] } {
  if (event.type === "close") return { state: { status: "closed" }, effects: [] }

  if (event.type === "join") {
    if (state.status !== "idle") return unchanged(state)

    return { state: { status: "ready", pending: [] }, effects: [] }
  }

  if (state.status !== "ready") return unchanged(state)

  if (event.type === "submit") {
    if (state.current) {
      return { state: { ...state, pending: [...state.pending, event.request] }, effects: [] }
    }

    return {
      state: { ...state, current: event.request },
      effects: [{ type: "respond", request: event.request }],
    }
  }

  if (state.current?.key !== event.key) return unchanged(state)
  const [current, ...pending] = state.pending

  return {
    state: { status: "ready", current, pending },
    effects: current ? [{ type: "respond", request: current }] : [],
  }
}

export function canJoinHouseTransport(state: HouseTransportState) {
  return state.status === "idle"
}

export function canSendHouseTransport(state: HouseTransportState) {
  return state.status === "ready"
}

function unchanged(state: HouseTransportState) {
  return { state, effects: [] }
}
