import { createEffect, createSignal, onCleanup } from "solid-js"

/** How long a model may stay silent before the chat says that it is the model, not the app. */
const SLOW_ANSWER_MS = 20_000

/** The turn that waits for the model's first word, by its message; none once it gave anything or something else waits. */
export function awaitingFirstWord(turn: {
  id: string | undefined
  busy: boolean
  /** The person is asked for an answer or an approval. */
  blocked: boolean
  answers: readonly { content: readonly unknown[]; retry?: unknown; error?: unknown }[]
}) {
  if (!turn.busy || turn.blocked) return

  if (turn.answers.some((answer) => answer.content.length > 0 || answer.retry || answer.error)) return

  return turn.id
}

/** Whether the same turn has waited longer than `limit`. It only tells: the wait goes on. */
export function createSlowAnswer(waiting: () => string | undefined, limit = SLOW_ANSWER_MS) {
  const [slow, setSlow] = createSignal<string>()

  createEffect(() => {
    const id = waiting()

    if (!id) return
    const timer = setTimeout(() => setSlow(id), limit)
    onCleanup(() => clearTimeout(timer))
  })

  return () => {
    const id = waiting()

    return id !== undefined && slow() === id
  }
}
