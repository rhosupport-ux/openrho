import { expect, test } from "bun:test"
import { lastSentence, talkState, type TalkFacts } from "./talk-state"

const quiet: TalkFacts = {
  failed: false,
  connecting: false,
  ears: "listening",
  cut: false,
  speaking: false,
  barging: false,
  heard: false,
  waiting: false,
  muted: false,
  hold: false,
}

const says = (facts: Partial<TalkFacts>) => talkState({ ...quiet, ...facts })

test("one word, by what matters most now", () => {
  expect(says({})).toBe("listening")
  expect(says({ waiting: true })).toBe("thinking")
  expect(says({ waiting: true, heard: true })).toBe("listening")
  expect(says({ speaking: true, waiting: true })).toBe("speaking")
  expect(says({ speaking: true, cut: true })).toBe("interrupted")
  expect(says({ muted: true })).toBe("muted")
  // Muted does not stop the answer that is on its way.
  expect(says({ muted: true, waiting: true })).toBe("thinking")
  expect(says({ muted: true, speaking: true })).toBe("speaking")
  expect(says({ ears: "idle", hold: true })).toBe("hold")
  expect(says({ ears: "downloading" })).toBe("getting")
  expect(says({ ears: "failed", waiting: true })).toBe("trouble")
  expect(says({ connecting: true, ears: "idle" })).toBe("connecting")
  expect(says({ failed: true, muted: true })).toBe("stopped")
})

// Asked for: a special look of the orb when an agent barges in, or else nobody can tell.
test("an agent that speaks up on its own is not shown as one that answers", () => {
  expect(says({ speaking: true, barging: true })).toBe("barging")
  expect(says({ speaking: true })).toBe("speaking")
  expect(says({ speaking: true, barging: true, cut: true })).toBe("interrupted")
  // Its words are made but not heard yet: nothing has barged in so far.
  expect(says({ barging: true, waiting: true })).toBe("thinking")
})

test("the card shows the last sentence, not the paragraph", () => {
  expect(lastSentence("The build is broken. Shall I fix it?")).toBe("Shall I fix it?")
  expect(lastSentence("Version 2.6.0 is out")).toBe("Version 2.6.0 is out")
  expect(lastSentence("Done. ")).toBe("Done.")
  expect(lastSentence("")).toBe("")
})
