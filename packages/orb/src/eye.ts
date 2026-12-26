// Whether the orb may look at the screen, and the look itself. Nothing is taken before the person has said yes.
export type Answer = "talk" | "always" | "no"

export type Look = { picture: string } | { refused: string }

export function createEye(input: {
  ask: () => Promise<Answer>
  /** The "always" the person said, kept across restarts. */
  always: { read: () => boolean; write: (value: boolean) => void }
  see: () => Promise<string>
}) {
  let answer: Promise<Answer> | undefined
  // Goes up each time the person turns looking off, so that a picture already on its way is dropped.
  let stopped = 0
  const no = { refused: "The person has not said you may look at the screen." }

  return {
    async look(): Promise<Look> {
      const at = stopped
      const said = input.always.read() ? "always" : await (answer ??= input.ask())
      if (said === "always" && at === stopped) input.always.write(true)
      if (said === "no" || at !== stopped) return no
      try {
        const picture = await input.see()
        return at === stopped ? { picture } : no
      } catch (error) {
        return { refused: error instanceof Error ? error.message : String(error) }
      }
    },
    /** The talk is over: a yes or a no for this talk is forgotten. */
    end() {
      answer = undefined
    },
    off() {
      stopped++
      input.always.write(false)
      answer = Promise.resolve("no")
    },
  }
}
