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
  name: "openrho-step-sign-solid",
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

const { StepSign } = await import("@/openrho/step-sign")

const { ChatDoing } = await import("@/openrho/chat-state")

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

test("a step's sign moves only while the step runs, and follows what the step is", () => {
  const [step, setStep] = createSignal<"test" | "web">("test")
  const [going, setGoing] = createSignal(false)
  const host = document.createElement("div")
  document.body.append(host)
  cleanups.push(
    render(
      () =>
        createComponent(StepSign, {
          get step() {
            return step()
          },
          get running() {
            return going()
          },
        }),
      host,
    ),
  )
  const sign = () => host.querySelector("svg")?.getAttribute("data-state")

  expect(sign()).toBe("test")
  expect(host.querySelector(".openrho-step-sign")?.getAttribute("aria-hidden")).toBe("true")
  expect(running()).toBe(0)

  setGoing(true)
  expect(running()).toBeGreaterThan(0)

  setStep("web")
  expect(sign()).toBe("web")

  setGoing(false)
  expect(running()).toBe(0)
})

test("with less motion asked for, a running step is a still picture", () => {
  document.documentElement.dataset.motion = "reduce"
  const host = document.createElement("div")
  document.body.append(host)
  cleanups.push(render(() => createComponent(StepSign, { step: "ssh", running: true }), host))

  expect(host.querySelector("svg")?.getAttribute("data-state")).toBe("ssh")
  expect(running()).toBe(0)
})

test("a working chat's second line says what it does now, and a resting one keeps its own words", () => {
  const [status, setStatus] = createSignal<"working" | "ready">("working")

  const [messages, setMessages] = createSignal<unknown[]>([
    {
      type: "assistant",
      time: { created: 1 },
      content: [
        {
          type: "tool",
          id: "call",
          name: "rhobear.web_search",
          time: { created: 2 },
          state: { status: "running", input: { query: "75 hard" }, metadata: {} },
        },
      ],
    },
  ])

  // SAFETY: the component reads only the status, the session's id and its message list.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the stub carries only the fields the component reads
  const entry = {
    get status() {
      return status()
    },
    ctx: { data: { session: { message: { list: () => messages(), sync: async () => undefined } } } },
    session: { id: "ses_doing" },
  } as unknown as Parameters<typeof ChatDoing>[0]["entry"]

  const container = mount(() => createComponent(ChatDoing, { entry, children: "openrho, this computer" }))

  expect(container.textContent).toBe("Searching the web")
  expect(container.querySelector("svg")?.getAttribute("data-state")).toBe("web")
  expect(container.querySelector('[aria-label="Search"]')).not.toBeNull()

  setMessages([])
  expect(container.textContent).toBe("openrho, this computer")

  setStatus("ready")
  expect(container.textContent).toBe("openrho, this computer")
})
