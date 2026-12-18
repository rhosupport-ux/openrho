import { prefersReduced, textSwap } from "./motion/motion.js"

// The OpenRho binding of the pinned house motion, kept out of the component so it can be tested on its own.
// `reduced` is the app's own setting; prefersReduced adds the system one (either reduces).

// Tool card state words: written plainly the first time, swapped on every real change after that.
export function stateSwap(el: HTMLElement) {
  let previous: string | undefined
  let run: ReturnType<typeof textSwap> | undefined

  return {
    set(next: string, reduced: boolean) {
      if (next === previous) return
      const first = previous === undefined
      previous = next

      if (first) {
        el.textContent = next

        return
      }

      run?.cancel()
      run = textSwap(el, next, { reduced: prefersReduced({ reduced }) })

      return run
    },
    cancel: () => run?.cancel(),
  }
}
