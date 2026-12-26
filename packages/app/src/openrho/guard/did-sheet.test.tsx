import { afterEach, describe, expect, test } from "bun:test"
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
  name: "did-sheet-solid",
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

const { WhatItDid, openDid } = await import("./did-sheet")

const cleanups: (() => void)[] = []

function mount(view: () => JSX.Element) {
  const container = document.createElement("div")
  document.body.append(container)

  const dispose = render(
    () =>
      createComponent(PlatformProvider, {
        // SAFETY: the test provides only the platform calls these components use.
        value: { platform: "web", openExternal() {}, restart() {}, notify() {} } as never,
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

afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

const script = {
  type: "tool",
  id: "prt_1",
  name: "execute",
  time: { created: 1 },
  state: { status: "completed", input: { code: "1 + 1" }, metadata: {}, content: [] },
}

const message = { type: "assistant", id: "msg_1", time: { created: 1 }, content: [script] }

describe("WhatItDid", () => {
  test("older history that arrives after the sheet opens is read", async () => {
    const [more, setMore] = createSignal(false)
    const loads: number[] = []

    mount(() =>
      createComponent(WhatItDid, {
        messages: () => [],
        older: {
          more,
          load: async () => {
            loads.push(1)
            setMore(false)
          },
        },
        reveal: () => {},
      }),
    )

    openDid()
    await settle()

    expect(loads).toHaveLength(0)

    // The transcript syncs a moment later and says there is older history.
    setMore(true)
    await settle()

    expect(loads.length).toBeGreaterThan(0)
  })

  test("a script with no steps is called a script", async () => {
    mount(() =>
      createComponent(WhatItDid, {
        // SAFETY: the sheet reads only the tool fields this message carries.
        messages: () => [message] as never,
        older: { more: () => false, load: async () => {} },
        reveal: () => {},
      }),
    )

    openDid()
    await settle()

    expect(document.body.textContent).toInclude("Ran a script")
    expect(document.body.textContent).not.toInclude("Ran a command:")
  })
})
