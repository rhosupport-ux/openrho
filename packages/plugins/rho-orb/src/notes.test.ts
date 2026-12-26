import { expect, test } from "bun:test"
import { createNotes } from "./notes"
import type { OrbNote } from "./shared"

const note = (id: string, title = id): OrbNote => ({ id, title, message: "", detail: "", asks: false })

const setup = () => {
  const shown: string[] = []
  const notes = createNotes<string>((now, more) => shown.push(`${now?.title ?? "nothing"}+${more}`))

  return { notes, shown }
}

test("the newest is on show, and a chat's later news takes the place of its earlier", () => {
  const { notes, shown } = setup()
  notes.tell("a", note("shop", "asks"))
  notes.tell("a", note("mail"))
  notes.tell("a", note("shop", "done"))
  expect(shown).toEqual(["asks+0", "mail+1", "done+1"])
})

test("opening one shows the next, closing takes all of them", () => {
  const { notes, shown } = setup()
  notes.tell("a", note("shop"))
  notes.tell("b", note("mail"))
  expect(notes.take("mail")).toEqual({ id: "mail", window: "b" })
  expect(shown.at(-1)).toBe("shop+0")
  notes.tell("b", note("mail"))
  notes.clear()
  expect(shown.at(-1)).toBe("nothing+0")
  expect(notes.take("mail")).toBeUndefined()
})

test("what was answered or read goes, and what a closed window sent goes with it", () => {
  const { notes, shown } = setup()
  notes.tell("a", note("shop"))
  notes.tell("b", note("mail"))
  notes.dismiss("mail")
  expect(shown.at(-1)).toBe("shop+0")
  const before = shown.length
  notes.dismiss("never shown")
  notes.closed("b")
  expect(shown.length).toBe(before)
  notes.closed("a")
  expect(shown.at(-1)).toBe("nothing+0")
})

test("news there is no room for is the computer's to show, at once; the rest hears when the bubble is there", async () => {
  const { notes } = setup()
  const told = Array.from({ length: 21 }, (_, i) => notes.tell("a", note(`n${i}`)))
  expect(await told[0]).toBe(false)
  notes.answer(true)
  expect(await Promise.all(told.slice(1))).toEqual(Array(20).fill(true))
  expect(notes.take("n0")).toBeUndefined()
  expect(notes.take("n1")?.id).toBe("n1")
})

test("a bubble that does not come leaves every waiting note to the computer", async () => {
  const { notes } = setup()
  const told = [notes.tell("a", note("shop")), notes.tell("a", note("mail"))]
  notes.answer(false)
  expect(await Promise.all(told)).toEqual([false, false])
})
