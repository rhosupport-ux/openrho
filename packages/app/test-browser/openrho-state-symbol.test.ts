import { afterEach, beforeEach, expect, test } from "bun:test"
import { createRequire } from "node:module"
import { createSignal, type JSX } from "solid-js"
import { createComponent, render } from "solid-js/web"

// Bun does not compile Solid JSX. Compile the real components with the same presets as Vite.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

// This file runs with --isolate. Replace the shared hyperscript preload so Solid owns JSX, refs, and effects.
Bun.plugin.clearAll()

Bun.plugin({
  name: "openrho-state-symbol-solid",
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

const { StateSymbol } = await import("@/openrho/state-symbol")

const { Line } = await import("@/openrho/kit")

const { OpenRhoChatState } = await import("@/openrho/chat-state")

const { LanguageProvider, UiI18nBridge } = await import("@/runtime/i18n/language")

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { createMemoryStorage } = await import("@/lab/dialog-runtime")

type Pending = { playState: string; cancel: () => void }

let animations: Pending[] = []

const originalAnimate = Element.prototype.animate

const cleanups: (() => void)[] = []

const running = () => animations.filter((animation) => animation.playState === "running").length

beforeEach(() => {
  animations = []
  // happy-dom has no Web Animations: every animation is remembered so a test can count the ones still running.
  Element.prototype.animate = function () {
    const entry: Pending = {
      playState: "running",
      cancel() {
        entry.playState = "idle"
      },
    }

    animations.push(entry)

    // SAFETY: the state symbol part reads finished, playState and cancel from what animate() returns.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a stub carries only those three members
    const animation = {
      get playState() {
        return entry.playState
      },
      finished: new Promise<void>(() => undefined),
      cancel: entry.cancel,
    } as unknown as Animation

    return animation
  }
})

afterEach(() => {
  Element.prototype.animate = originalAnimate
  cleanups.splice(0).forEach((dispose) => dispose())
  document.body.replaceChildren()
  document.head.replaceChildren()
  document.documentElement.removeAttribute("data-motion")
})

function mount(view: () => JSX.Element, host?: HTMLElement) {
  const container = host ?? document.createElement("div")

  if (!host) document.body.append(container)

  const platform = {
    platform: "web" as const,
    openExternal() {},
    restart: async () => {},
    notify: async () => {},
    storage: createMemoryStorage(),
  }

  cleanups.push(
    render(
      () =>
        createComponent(PlatformProvider, {
          value: platform,
          get children() {
            return createComponent(LanguageProvider, {
              locale: "en",
              get children() {
                return createComponent(UiI18nBridge, {
                  get children() {
                    return view()
                  },
                })
              },
            })
          },
        }),
      container,
    ),
  )

  return container
}

test("a row mounted before Reduce motion was switched on stays still when its chat starts working", () => {
  document.documentElement.dataset.motion = "full"
  const [state, setState] = createSignal<"done" | "works">("done")

  mount(() =>
    createComponent(StateSymbol, {
      get state() {
        return state()
      },
    }),
  )

  expect(running()).toBe(0)
  document.documentElement.dataset.motion = "reduce"
  setState("works")
  expect(running()).toBe(0)
})

test("with full motion a chat that starts working moves its symbol", () => {
  document.documentElement.dataset.motion = "full"
  const [state, setState] = createSignal<"done" | "works">("done")

  mount(() =>
    createComponent(StateSymbol, {
      get state() {
        return state()
      },
    }),
  )

  expect(running()).toBe(0)
  setState("works")
  expect(running()).toBeGreaterThan(0)
})

test("the live agents page row draws its state symbol when the row is pointed at", () => {
  const container = mount(() =>
    createComponent(Line, {
      title: "An agent",
      detail: "Claude · project",
      end: createComponent(StateSymbol, { state: "done" }),
    }),
  )

  const row = container.querySelector(".rb-li")

  const words = row?.querySelector("b")

  expect(row).not.toBeNull()
  expect(words).not.toBeNull()
  expect(running()).toBe(0)

  words!.dispatchEvent(new Event("pointerover", { bubbles: true }))
  expect(running()).toBeGreaterThan(0)
})

test("the chat row tells a screen reader the whole state, not just the short word", () => {
  const button = document.createElement("button")

  button.className = "rb-thread-row"
  document.body.append(button)

  const session = {
    id: "ses_state",
    title: "A chat",
    time: { created: 0, updated: 0 },
    state: { name: "broke-off", reason: "error" },
  }

  // SAFETY: the component reads only the session, its state, the connection and the message list of an entry.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the stub carries only the fields the component reads
  const entry = {
    status: "ready",
    ctx: {
      sdk: { scope: "local", connection: { status: () => "connected" } },
      data: {
        session: {
          get: (id: string) => (id === session.id ? session : undefined),
          message: { list: () => [], sync: async () => undefined },
        },
      },
    },
    server: "local",
    session,
  } as unknown as Parameters<typeof OpenRhoChatState>[0]["entry"]

  mount(() => createComponent(OpenRhoChatState, { entry }), button)

  const state = button.querySelector(".rb-chat-state")
  expect(state?.textContent?.trim()).toBe("Error")
  expect(state?.getAttribute("title")).toBe("Stopped: an error")
  expect(state?.getAttribute("aria-label")).toBe("Stopped: an error")
})

test("an empty chat says New, and one stopped before its first answer says Stopped", async () => {
  let reads = 0
  const [list, setList] = createSignal<unknown[]>([])
  const session = { id: "ses_empty", title: "Long question", time: { created: 0, updated: 0, busy: 5 } }

  // SAFETY: the component reads only the session, the connection and the message list of an entry.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the stub carries only the fields the component reads
  const entry = {
    status: "ready",
    ctx: {
      sdk: { scope: "local", connection: { status: () => "connected" } },
      data: {
        session: {
          get: () => session,
          message: {
            list,
            // As the store does: a read that finds nothing still puts a new list there.
            sync: async () => {
              reads += 1
              setList([])
            },
          },
        },
      },
    },
    server: "local",
    session,
  } as unknown as Parameters<typeof OpenRhoChatState>[0]["entry"]

  const row = document.createElement("div")
  document.body.append(row)
  mount(() => createComponent(OpenRhoChatState, { entry }), row)
  expect(row.textContent).toContain("Unknown")
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(row.textContent).toBe("Stopped")
  expect(reads).toBe(1)

  const fresh = document.createElement("div")
  document.body.append(fresh)
  const never = { ...entry, session: { ...session, id: "ses_new", time: { created: 0, updated: 0 } } } as typeof entry
  mount(() => createComponent(OpenRhoChatState, { entry: never }), fresh)
  expect(fresh.textContent).toBe("New")
  expect(reads).toBe(1)
})
