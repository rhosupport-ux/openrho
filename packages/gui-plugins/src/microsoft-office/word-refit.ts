import type { WordFirstPages } from "./word-protocol"

/**
 * Has a document laid out again once its pane rests at another width. The worker holds the new layout before it
 * answers, so an answer is always shown, and the next width waits for it: otherwise the window would keep pages the
 * worker no longer has.
 */
export function createRefit(input: {
  readonly wait: number
  readonly fit: (width: number) => Promise<WordFirstPages | undefined>
  readonly show: (first: WordFirstPages) => void
}) {
  const state: {
    timer?: ReturnType<typeof setTimeout>
    pane?: number
    asked?: number
    running: boolean
    disposed: boolean
  } = { running: false, disposed: false }

  const settle = () => {
    clearTimeout(state.timer)
    if (state.disposed || state.running || state.pane === undefined || state.pane === state.asked) return

    state.timer = setTimeout(send, input.wait, state.pane)
  }

  const send = async (width: number) => {
    state.running = true
    state.asked = width
    // A refit that fails leaves the pages as they are.
    const first = await input.fit(width).catch(() => undefined)

    state.running = false
    if (first && !state.disposed) input.show(first)

    settle()
  }

  return {
    /** The width the pane has for a page; undefined while the document cannot be laid out again. */
    pane: (width: number | undefined) => {
      state.pane = width
      settle()
    },
    dispose: () => {
      state.disposed = true
      clearTimeout(state.timer)
    },
  }
}
