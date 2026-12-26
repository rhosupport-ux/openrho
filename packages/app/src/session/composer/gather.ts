/** How long nothing more is written before the words in a row go in. */
export const GATHER_MS = 1_500

/**
 * Words written in a row while it works go in together. The first would otherwise push the running command aside at
 * once and go in alone, and the second would wait for the step after. So the push waits until nothing more was sent or
 * typed for a moment; one push then serves them all.
 */
export function createGather(quietMs = GATHER_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let push: (() => Promise<void>) | undefined

  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const run = push

      push = undefined
      void run?.()
    }, quietMs)
  }

  return {
    /** Something was typed: more words may follow. */
    typed: () => {
      if (push) wait()
    },
    send: (next: () => Promise<void>) => {
      push = next
      wait()

      return Promise.resolve()
    },
  }
}
