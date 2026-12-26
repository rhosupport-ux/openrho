import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import type { Notice } from "@openrho/plugin/gui"
import { setup } from "./window"

type Presenter = { show: (notice: Notice) => Promise<boolean>; dismiss: (id: string) => void }

/** An app window with the orb's main side played by `tell`. */
function join(tell: (id: string) => Promise<boolean>) {
  let presenter: Presenter | undefined
  let show = (_id: string) => {}
  const opened: string[] = []

  const orb = {
    tell: (note: { id: string }) => tell(note.id),
    dismiss: async () => {},
    fresh: async () => {},
    on: (name: string, listener: (id: string) => void) => {
      if (name === "show") show = listener
    },
  }

  const ctx = { main: () => orb, attention: { present: (next: Presenter) => ((presenter = next), () => {}) } }
  const stop = createRoot((dispose) => {
    void setup(ctx as never)

    return dispose
  })
  const notice = (id: string) => ({ id, title: id, open: () => void opened.push(id) }) as Notice

  return { say: (id: string) => presenter!.show(notice(id)), dismiss: (id: string) => presenter!.dismiss(id), press: (id: string) => show(id), opened, stop }
}

test("news the bubble showed opens from it, once", async () => {
  const win = join(async () => true)
  expect(await win.say("shop")).toBe(true)
  win.press("shop")
  win.press("shop")
  expect(win.opened).toEqual(["shop"])
  win.stop()
})

test("news the bubble did not show, or could not be told, opens nothing later", async () => {
  const win = join(async (id) => {
    if (id === "gone") throw new Error("the orb is off")

    return false
  })
  expect(await win.say("no")).toBe(false)
  expect(await win.say("gone")).toBe(false)
  win.press("no")
  win.press("gone")
  expect(win.opened).toEqual([])
  win.stop()
})

test("an answer that comes after the app took the news back leaves nothing behind", async () => {
  let answer = (_shown: boolean) => {}
  const win = join(() => new Promise((resolve) => (answer = resolve)))
  const said = win.say("late")
  win.dismiss("late")
  answer(true)
  await said
  win.press("late")
  expect(win.opened).toEqual([])
  win.stop()
})

test("it keeps no more news than the bubble does", async () => {
  const win = join(async () => true)
  for (let i = 0; i < 25; i++) await win.say(`n${i}`)
  win.press("n0")
  win.press("n24")
  expect(win.opened).toEqual(["n24"])
  win.stop()
})
