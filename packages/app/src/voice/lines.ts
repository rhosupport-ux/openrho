import type { Agent } from "@openrho/schema/agent"

type Line = { key: string; text: string; voice?: Agent.Voice }

/** What a talk reads aloud, one line after the other. The reader itself knows only one at a time. */
export function createLines(read: (line: Line) => Promise<unknown> | undefined, heard: () => string | undefined) {
  let waiting: Line[] = []
  let now: Line | undefined

  const start = (line: Line) => {
    now = line
    void Promise.resolve(read(line)).then(() => {
      if (now !== line) return
      now = undefined
      const next = waiting.shift()

      // A line somebody stopped, or that made no sound, takes what follows it along.
      if (heard() !== line.key) waiting = []
      else if (next) start(next)
    })
  }

  return {
    /** `follow`: after what is being read; otherwise at once, in its place. */
    say(line: Line, follow = false) {
      if (follow && now) return void waiting.push(line)
      waiting = []
      start(line)
    },
    /** A line is being made or heard, or one waits. */
    busy: () => !!now,
    clear() {
      waiting = []
      now = undefined
    },
  }
}
