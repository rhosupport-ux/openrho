import { afterEach, beforeEach, expect, test } from "bun:test"
import { holdToastsWhileFocused, NEWS_MS, showToast, toaster } from "@openrho/ui/toast"
import { createComponent, type Component } from "solid-js"
import { render } from "solid-js/web"

type Drawn = { id: number; duration?: number; onAutoClose?: () => void; onDismiss?: () => void }

// The toaster belongs to packages/ui, so it is looked up from there.
// SAFETY: solid-sonner exports both; of `toast` only `getToasts` is read, whose records carry these fields.
const { toast, Toaster } = (await import(Bun.resolveSync("solid-sonner", `${import.meta.dir}/../../ui/src`))) as {
  toast: { getToasts: () => Drawn[] }
  Toaster: Component
}

const drawn = (id: number) => toast.getToasts().find((item) => item.id === id)!

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const element = (id: number) => document.querySelector<HTMLElement>(`[data-testid="toast-v2-${id}"]`)!

let takeDown = () => {}

beforeEach(async () => {
  // happy-dom has no Web Animations, and the nudge a repeated toast gives is not what is asked here.
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: () => undefined })
  const remove = render(() => createComponent(Toaster, {}), document.body)
  const release = holdToastsWhileFocused(document.body)

  takeDown = () => {
    release()
    remove()
  }

  await wait(20)
})

afterEach(() => {
  toaster.dismiss()
  takeDown()
})

test("news leaves by itself and says so; being closed is said another way", () => {
  const said: string[] = []

  const news = (title: string) =>
    showToast({ title, duration: NEWS_MS, onDismiss: () => said.push("closed"), onExpire: () => said.push("expired") })

  const first = drawn(news("An update is ready"))
  expect(first.duration).toBe(12_000)
  first.onAutoClose?.()
  expect(said).toEqual(["expired"])

  drawn(news("Another update is ready")).onDismiss?.()
  expect(said).toEqual(["expired", "closed"])
})

test("what a person must see stays", () => {
  expect(drawn(showToast({ title: "A key could not be read", persistent: true })).duration).toBe(
    Number.POSITIVE_INFINITY,
  )
})

test("news said again stays its whole time again", async () => {
  const said: string[] = []
  showToast({ title: "Said twice", duration: 400, onExpire: () => said.push("first") })
  await wait(250)
  showToast({ title: "Said twice", duration: 400, onExpire: () => said.push("second") })
  await wait(250)
  expect(said).toEqual([])
  await wait(300)
  expect(said).toEqual(["second"])
})

test("news waits while the keyboard is on its button, and goes after it left", async () => {
  const said: string[] = []

  const id = showToast({ title: "Reach me", duration: 200, onExpire: () => said.push("expired") })
  await wait(50)
  const news = element(id)
  const close = news.querySelector<HTMLElement>("[data-close-button]")!

  news.focus()
  await wait(300)
  close.focus()
  await wait(300)
  expect(document.activeElement).toBe(close)
  expect(said).toEqual([])

  close.blur()
  await wait(300)
  expect(said).toEqual(["expired"])
})

test("news said again while the keyboard is on it keeps waiting", async () => {
  const said: string[] = []
  const news = () => showToast({ title: "Again", duration: 200, onExpire: () => said.push("expired") })
  const id = news()
  await wait(50)
  element(id).focus()
  expect(news()).toBe(id)
  await wait(400)
  expect(said).toEqual([])

  element(id).blur()
  await wait(400)
  expect(said).toEqual(["expired"])
})
