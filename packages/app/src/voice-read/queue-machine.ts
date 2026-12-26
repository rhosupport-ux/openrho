import type { Agent } from "@openrho/schema/agent"

export type ReadQueueItem = {
  id: string
  /** The text part of the answer it is a sentence of, named as its Listen bar names it. */
  message: string
  question: number
  text: string
  voice?: Agent.Voice
}

export type ReadQueueState = { type: "idle" } | { type: "speaking"; current: ReadQueueItem; pending: ReadQueueItem[] }

export type ReadQueueEvent =
  | { type: "offer"; item: ReadQueueItem }
  | { type: "settled"; id: string }
  | { type: "silence" }

export type ReadQueueEffect = { type: "stop" } | { type: "read"; item: ReadQueueItem }

export type ReadQueueTransition = { state: ReadQueueState; effects: ReadQueueEffect[] }

const sameVoice = (left: Agent.Voice | undefined, right: Agent.Voice | undefined) =>
  JSON.stringify(left) === JSON.stringify(right)

const transition = (state: ReadQueueState, effects: ReadQueueEffect[]): ReadQueueTransition => ({ state, effects })

export const initialReadQueue: ReadQueueState = { type: "idle" }

/** One audible stream. A newer question pre-empts older work; sentences within it keep their order. */
export function transitionReadQueue(state: ReadQueueState, event: ReadQueueEvent): ReadQueueTransition {
  if (event.type === "silence") {
    return state.type === "idle" ? transition(state, []) : transition(initialReadQueue, [{ type: "stop" }])
  }

  if (event.type === "offer") {
    if (state.type === "idle")
      return transition({ type: "speaking", current: event.item, pending: [] }, [{ type: "read", item: event.item }])

    if (event.item.question < state.current.question) return transition(state, [])

    if (event.item.question > state.current.question)
      return transition({ type: "speaking", current: event.item, pending: [] }, [
        { type: "stop" },
        { type: "read", item: event.item },
      ])

    return transition({ ...state, pending: [...state.pending, event.item] }, [])
  }

  if (state.type === "idle" || state.current.id !== event.id) return transition(state, [])
  const [next, ...rest] = state.pending

  if (!next) return transition(initialReadQueue, [])
  // Everything already written goes in one piece: a voice that comes over the net has no gap between sentences then.
  const other = rest.findIndex((item) => item.message !== next.message || !sameVoice(item.voice, next.voice))
  const along = other < 0 ? rest : rest.slice(0, other)
  const current = { ...next, text: [next, ...along].map((item) => item.text).join(" ") }
  const pending = rest.slice(along.length)

  return transition({ type: "speaking", current, pending }, [{ type: "read", item: current }])
}
