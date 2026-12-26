import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { createRequire } from "node:module"
import { createComponent, createSignal, type JSX } from "solid-js"
import { render } from "solid-js/web"

// Bun cannot compile Solid JSX for components. Replace the shared hyperscript preload with the real compiler, and
// import the parts after it is in place. This file runs with --isolate, so clearing the plugins touches no other file.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "loading-solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({
      contents: transformSync(
        (await Bun.file(args.path).text()).replace(/import\.meta\.glob(?:<[^>]*>)?\([^)]*\)/g, "({})"),
        {
          filename: args.path,
          presets: [solid.resolve("babel-preset-solid"), solid.resolve("@babel/preset-typescript")],
        },
      ).code,
      loader: "js",
    }))
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
  },
})

const { LanguageProvider } = await import("@/runtime/i18n/language")

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { ChatLoading } = await import("./chat-shapes")

const { Loading } = await import("./kit")

const { Account } = await import("./shared")

const cleanups: (() => void)[] = []

function mount(view: () => JSX.Element) {
  const container = document.createElement("div")
  document.body.append(container)

  const dispose = render(
    () =>
      createComponent(PlatformProvider, {
        value: { platform: "web", openExternal() {} },
        get children() {
          return createComponent(LanguageProvider, {
            locale: "en",
            get children() {
              return view()
            },
          })
        },
      }),
    container,
  )

  cleanups.push(() => {
    dispose()
    container.remove()
  })

  return container
}

// Solid runs effects in a microtask; let them land before advancing the clock.
const settle = async () => {
  for (let index = 0; index < 5; index++) await Promise.resolve()
}

const loadingPart = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-component="loading-shapes"]')

const chatPart = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-component="chat-shapes"]')

beforeEach(() => void jest.useFakeTimers())

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  document.body.innerHTML = ""
  delete document.documentElement.dataset.motion
  jest.useRealTimers()
})

describe("the grey shapes part", () => {
  test("a list shows nothing at first, then grey rows in the form of the rows that come", async () => {
    const container = mount(() => createComponent(Loading, { rows: 2 }))
    await settle()

    const box = loadingPart(container)
    expect(box).not.toBeNull()
    expect(box!.getAttribute("data-visible")).toBeNull()
    expect(box!.getAttribute("role")).toBe("status")
    expect(box!.getAttribute("aria-label")).toBe("Loading…")
    expect(box!.querySelectorAll(".rb-li").length).toBe(2)
    expect(box!.querySelectorAll(".or-sk").length).toBe(4)

    jest.advanceTimersByTime(249)
    await settle()
    expect(loadingPart(container)!.getAttribute("data-visible")).toBeNull()

    jest.advanceTimersByTime(1)
    await settle()
    expect(loadingPart(container)!.getAttribute("data-visible")).toBe("true")
  })

  test("the account shows grey rows while it waits, and the content the moment it is there", async () => {
    const [read, setRead] = createSignal<string>()

    const container = mount(() =>
      createComponent(Account, {
        get read() {
          return read()
        },
        error: undefined,
        failed: "Failed",
        retry: () => {},
        signedOut: "Signed out",
        children: (value: string) => value,
      }),
    )

    await settle()

    jest.advanceTimersByTime(250)
    await settle()
    expect(container.textContent).not.toContain("Loading")
    expect(loadingPart(container)).not.toBeNull()
    expect(loadingPart(container)!.querySelectorAll(".rb-li").length).toBe(3)

    setRead("Ada")
    await settle()
    expect(container.textContent).toBe("Ada")
    expect(loadingPart(container)).toBeNull()
  })
})

describe("an opened chat before its first message", () => {
  test("shows a message at the right and three lines of an answer at the left, twice", async () => {
    const [visible, setVisible] = createSignal(true)
    const container = mount(() => createComponent(ChatLoading, { visible }))
    await settle()

    expect(chatPart(container)).not.toBeNull()
    expect(chatPart(container)!.getAttribute("data-visible")).toBeNull()

    jest.advanceTimersByTime(250)
    await settle()
    expect(chatPart(container)!.getAttribute("data-visible")).toBe("true")
    expect(chatPart(container)!.querySelectorAll(".or-chat-shape-ask").length).toBe(2)
    expect(chatPart(container)!.querySelectorAll(".or-chat-shape-answer").length).toBe(2)
    expect(chatPart(container)!.querySelectorAll(".or-chat-shape-answer .or-sk").length).toBe(6)

    setVisible(false)
    await settle()
    expect(chatPart(container)!.getAttribute("data-visible")).toBeNull()

    jest.advanceTimersByTime(149)
    await settle()
    expect(chatPart(container)).not.toBeNull()

    jest.advanceTimersByTime(1)
    await settle()
    expect(chatPart(container)).toBeNull()
  })

  test("old messages show at once: the shapes never start for a chat that already has some", async () => {
    const [visible, setVisible] = createSignal(false)
    const container = mount(() => createComponent(ChatLoading, { visible }))
    await settle()

    jest.advanceTimersByTime(1_000)
    await settle()
    expect(chatPart(container)).toBeNull()
  })

  test("reduced motion: the shapes stand still and go the moment the content is there", async () => {
    document.documentElement.dataset.motion = "reduce"

    const [visible, setVisible] = createSignal(true)
    const container = mount(() => createComponent(ChatLoading, { visible }))
    await settle()

    jest.advanceTimersByTime(250)
    await settle()
    expect(chatPart(container)).not.toBeNull()
    expect(chatPart(container)!.getAttribute("data-visible")).toBe("true")

    setVisible(false)
    await settle()
    expect(chatPart(container)).toBeNull()
  })
})
