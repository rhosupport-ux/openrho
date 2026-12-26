import { afterEach, expect, mock, test } from "bun:test"
import { createRequire } from "node:module"
import { createComponent, Suspense } from "solid-js"
import { render } from "solid-js/web"
import type { MemoryDisk } from "@openrho/schema/memory-disk"

// Bun cannot compile Solid JSX for components, as in openrho/loading.test.tsx. This file runs with --isolate, so
// clearing the plugins and standing in for the engine touch no other file.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "memory-disk-solid",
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

const GB = 1_000_000_000

const numbers: MemoryDisk.State = {
  memory: { total: 16 * GB, free: 8 * GB },
  disk: { total: 500 * GB, free: 100 * GB },
  app: GB,
  loaded: [],
  stale: [],
  caches: 0,
}

/** How the engine answers the page's next question about the numbers. */
let answer: () => Promise<MemoryDisk.State> = async () => numbers

/** The page's own clock, pressed by hand: it asks for the numbers again. */
let tick = () => {}

const engine = {
  state: () => answer(),
  place: async (input: { id: MemoryDisk.PlaceID }) => ({ id: input.id, bytes: 0, unreadable: 0 }),
  processes: async () => [],
  clear: async () => undefined,
  copies: { read: async () => ({ enabled: false }), update: async () => undefined, run: async () => undefined },
}

mock.module("@/runtime/server/client", () => ({
  useServerSDK: () => ({ server: { type: "http" }, api: { experimental: { memoryDisk: engine } } }),
}))
mock.module("@/runtime/server/runtime", () => ({ useGlobal: () => ({ serverCtx: () => undefined }) }))
mock.module("@/runtime/server/registry", () => ({ ServerConnection: { key: () => "here" } }))
mock.module("@/shell/tabs/tabs", () => ({ useTabs: () => ({ store: [] }) }))
mock.module("@/jobs/source", () => ({ useJobSource: () => ({ running: () => [], terminals: () => [] }) }))

const { LanguageProvider } = await import("@/runtime/i18n/language")

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { SettingsMemoryDisk } = await import("./memory-disk")

const cleanups: (() => void)[] = []

afterEach(() => cleanups.splice(0).forEach((clean) => clean()))

/** The page where it stands in the app: under the window's one Loading sign, which hides all it holds. */
function open() {
  const every = globalThis.setInterval
  // @ts-expect-error - only the page's own clock is asked for here
  globalThis.setInterval = (run: () => void) => {
    tick = run

    return 0
  }

  const host = document.createElement("div")

  document.body.append(host)

  const dispose = render(
    () =>
      createComponent(PlatformProvider, {
        value: { platform: "web", openExternal() {}, restart: async () => {}, notify: async () => {} },
        get children() {
          return createComponent(LanguageProvider, {
            locale: "en",
            get children() {
              return createComponent(Suspense, {
                fallback: "THE PAGE IS GONE",
                get children() {
                  return createComponent(SettingsMemoryDisk, {})
                },
              })
            },
          })
        },
      }),
    host,
  )

  globalThis.setInterval = every
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return host
}

test("the page stays while it waits for its first numbers", async () => {
  const first = Promise.withResolvers<MemoryDisk.State>()

  answer = () => first.promise

  const page = open()

  await Bun.sleep(20)
  expect(page.textContent).not.toContain("THE PAGE IS GONE")

  first.resolve(numbers)
  await Bun.sleep(20)
  expect(page.textContent).toContain("8.0 GB of 16 GB in use")
})

test("the page says what it is, like every other page of Settings", async () => {
  answer = async () => numbers

  const page = open()

  await Bun.sleep(20)
  expect(page.querySelector("h2")?.textContent).toBe("Memory and disk")
})

test("the page stays while it asks for its numbers again", async () => {
  answer = async () => numbers

  const page = open()

  await Bun.sleep(20)
  expect(page.textContent).toContain("8.0 GB of 16 GB in use")

  answer = () => new Promise(() => {})
  tick()
  await Bun.sleep(20)
  expect(page.textContent).toContain("8.0 GB of 16 GB in use")
})

test("numbers that do not come say so, and Try again brings them", async () => {
  answer = async () => {
    throw new Error("the engine did not answer")
  }

  const page = open()

  await Bun.sleep(20)
  expect(page.textContent).toContain("The numbers did not load.")

  answer = async () => numbers
  page.querySelector("button")!.click()
  await Bun.sleep(20)
  expect(page.textContent).toContain("8.0 GB of 16 GB in use")
})

test("Remove on the question takes the model away", async () => {
  const clear = mock(async () => undefined)
  engine.clear = clear
  answer = async () => ({
    ...numbers,
    stale: [{ id: "llama3:latest", name: "llama3", bytes: 4 * GB, runner: "ollama" }],
  })
  open()
  await Bun.sleep(20)

  const press = (label: string) =>
    [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === label)!.click()

  press("Clear")
  await Bun.sleep(20)
  press("Remove")
  await Bun.sleep(20)
  expect(clear).toHaveBeenCalledWith({ what: "model", id: "llama3:latest" })
})
