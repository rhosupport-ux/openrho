import { afterEach, expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { createDrawer, somethingOver } from "./drawer"

afterEach(() => document.body.replaceChildren())

test("the side bar comes out only in a narrow window, and is put away when the window grows", async () => {
  await createRoot(async (dispose) => {
    const [narrow, setNarrow] = createSignal(false)
    const drawer = createDrawer(narrow)
    await Promise.resolve()
    drawer.show()
    expect(drawer.open()).toBe(false)
    setNarrow(true)
    await Promise.resolve()
    expect(drawer.open()).toBe(false)
    drawer.show()
    expect(drawer.open()).toBe(true)
    setNarrow(false)
    await Promise.resolve()
    setNarrow(true)
    await Promise.resolve()
    expect(drawer.open()).toBe(false)
    dispose()
  })
})

test("a closed drawer that stays in the page does not take Escape", () => {
  document.body.innerHTML = '<div role="dialog" data-closed=""></div>'
  expect(somethingOver()).toBe(false)
  document.body.innerHTML = '<div role="menu"></div>'
  expect(somethingOver()).toBe(true)
})
