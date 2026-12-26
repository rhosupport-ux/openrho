import { createEffect, on } from "solid-js"

/**
 * Looks once each time the page opens, and again when its Look Again is pressed while it is open. Nothing is asked
 * while the page is closed: GitHub is never read for a page nobody sees.
 */
export function createOpenLook(input: { open: () => boolean; look: () => void | Promise<void> }) {
  createEffect(
    on(input.open, (open) => {
      if (open) void input.look()
    }),
  )

  return {
    again() {
      if (input.open()) void input.look()
    },
  }
}
