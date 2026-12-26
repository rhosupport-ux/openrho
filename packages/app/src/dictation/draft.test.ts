import { expect, test } from "bun:test"
import { createDictationDraft } from "./draft"

function box(text: string, cursor = text.length) {
  const state = { text, cursor }

  return {
    state,
    text: () => state.text,
    cursor: () => state.cursor,
    attached: () => 0,
    replace(start: number, end: number, content: string) {
      state.text = state.text.slice(0, start) + content + state.text.slice(end)
      state.cursor = start + content.length
    },
  }
}

const words = (settled: string, live: string) => ({ type: "words" as const, settled, live })

test("words are written at the caret, spaced, and rewritten as they improve", () => {
  const draft = box("Please and thanks", 6)
  const write = createDictationDraft(draft)
  write(words("", "fix a bug"))
  expect(draft.state.text).toBe("Please fix a bug and thanks")
  write(words("Fix the bug.", "then"))
  expect(draft.state.text).toBe("Please Fix the bug. then and thanks")
  write({ type: "done", text: "Fix the bug. Then test it." })
  expect(draft.state.text).toBe("Please Fix the bug. Then test it. and thanks")
})

test("words the person edits stay theirs, and the next sentence goes at the caret", () => {
  const draft = box("")
  const write = createDictationDraft(draft)
  write(words("", "male Bob"))
  draft.state.text = "mail Bob"
  draft.state.cursor = 8
  write(words("", "male Bob today"))
  expect(draft.state.text).toBe("mail Bob")
  write(words("Male Bob today.", ""))
  expect(draft.state.text).toBe("mail Bob")
  write(words("Male Bob today.", "and Ann"))
  expect(draft.state.text).toBe("mail Bob and Ann")
  write({ type: "done", text: "Male Bob today. And Ann." })
  expect(draft.state.text).toBe("mail Bob And Ann.")
})

test("typing in front of the words moves them and changes nothing else", () => {
  const draft = box("")
  const write = createDictationDraft(draft)
  write(words("", "one"))
  draft.state.text = "Hey: one"
  write(words("One.", ""))
  expect(draft.state.text).toBe("Hey: One.")
})

test("a question that was sent or cleared ends the dictation", () => {
  const draft = box("")
  const write = createDictationDraft(draft)
  expect(write(words("", "send this"))).toBe(true)
  draft.state.text = ""
  expect(write(words("Send this.", ""))).toBe(false)
  expect(draft.state.text).toBe("")
})

test("the same word typed in front stays the person's", () => {
  const draft = box("")
  const write = createDictationDraft(draft)
  write(words("", "one"))
  draft.state.text = "one one"
  draft.state.cursor = 4
  write(words("One.", ""))
  expect(draft.state.text).toBe("one one")
})

test("typing after the words, or in front of words said twice, moves nothing that is not dictated", () => {
  const draft = box("go go ", 6)
  const write = createDictationDraft(draft)
  write(words("", "go"))
  draft.state.text = "well, go go go"
  write(words("Go.", ""))
  expect(draft.state.text).toBe("well, go go Go.")
  draft.state.text += " thanks"
  write(words("Go. Now.", ""))
  expect(draft.state.text).toBe("well, go go Go. Now. thanks")
})
