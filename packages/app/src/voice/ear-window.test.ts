import { expect, mock, test } from "bun:test"
import { createRequire } from "node:module"
import { createComponent, createEffect } from "solid-js"
import { render } from "solid-js/web"
import type { EarPlatform, EarState } from "@/runtime/platform/ear"
import type { Platform } from "@/runtime/platform/platform"

// Bun does not compile Solid JSX. Compile the real components with the same presets as Vite.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

// This file runs with --isolate. Replace the shared hyperscript preload so Solid owns JSX, refs, and effects.
Bun.plugin.clearAll()

Bun.plugin({
  name: "ear-window-solid",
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

// The ear's window needs the chat's commands and tabs to open a talk in; this window's ear has neither.
const commands: string[] = []

mock.module("@/shell/commands/command", () => ({
  useCommand: () => ({
    options: [{ id: "voice.talk" }, { id: "voice.call" }],
    trigger: (id: string) => commands.push(id),
  }),
}))

mock.module("@/shell/tabs/tabs", () => ({ useTabs: () => ({ store: [] }), tabHref: () => "/" }))

mock.module("@solidjs/router", () => ({ useNavigate: () => () => {} }))

mock.module("@/dictation/capture", () => ({ openMicrophone: async () => ({ stop() {} }) }))

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { defaultSettings, SettingsProvider, useSettings } = await import("@/settings/model")

const { EarProvider, useEar } = await import("@/voice/ear")

// Both windows share one settings store, as the desktop's namespaces are shared.
const stored = { value: JSON.stringify({ ...defaultSettings, speech: { ...defaultSettings.speech, heyRho: true } }) }

function storage(delayMs: number) {
  return {
    getItem: async () => {
      if (delayMs) await Bun.sleep(delayMs)

      return stored.value
    },
    setItem: async (_key: string, value: string) => {
      stored.value = value
    },
    removeItem: async () => {},
  }
}

/** The one ear in main, as every window sees it. */
function fakeEar() {
  let enabled = false
  const calls: boolean[] = []
  const talks: boolean[] = []
  const listeners = new Set<(state: EarState) => void>()
  const heard = new Set<() => void>()
  const state = (): EarState => ({ enabled, status: enabled ? { state: "listening" } : { state: "off" }, credit: "" })
  const notify = () => listeners.forEach((listener) => listener(state()))

  const ear: EarPlatform = {
    state: async () => state(),
    setEnabled: async (on) => {
      calls.push(on)

      if (enabled !== on) {
        enabled = on
        notify()
      }

      return { state: state() }
    },
    setTalking: async (active) => {
      talks.push(active)
    },
    setReading: async () => {},
    hear: async () => {},
    fail: async () => ({ state: state() }),
    onState: (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    onHeard: (listener) => {
      heard.add(listener)

      return () => heard.delete(listener)
    },
  }

  return { ear, calls, talks, say: () => heard.forEach((listener) => listener()) }
}

/** One window of the app: the settings store it reads, and the ear it shows. */
function window(input: { settingsWindow: boolean; ear: EarPlatform; delayMs?: number }) {
  const platform: Platform = {
    platform: "desktop",
    windowID: "one",
    settingsWindow: input.settingsWindow,
    ear: input.ear,
    storage: () => storage(input.delayMs ?? 0),
    openExternal: () => {},
    restart: async () => {},
    notify: async () => {},
    openDirectoryPickerDialog: async () => null,
  }

  const container = document.createElement("div")
  document.body.append(container)

  function Shown() {
    const settings = useSettings()
    const ear = useEar()
    const text = document.createTextNode("")

    createEffect(() => {
      text.textContent = `${settings.speech.heyRho()}/${ear.state()?.enabled}`
    })

    return text
  }

  const dispose = render(
    () =>
      createComponent(PlatformProvider, {
        value: platform,
        get children() {
          return createComponent(SettingsProvider, {
            get children() {
              return createComponent(EarProvider, {
                get children() {
                  return createComponent(Shown, {})
                },
              })
            },
          })
        },
      }),
    container,
  )

  return { dispose, container }
}

/** A busy machine runs the store's read late: wait for what the window does, not for a fixed time. */
const until = async (done: () => boolean) => {
  for (let pass = 0; pass < 400 && !done(); pass++) await Bun.sleep(5)
}

test("a window whose settings are still loading never turns the ear off", async () => {
  const run = fakeEar()
  const main = window({ settingsWindow: false, ear: run.ear })
  await until(() => run.calls.length > 0)
  expect(run.calls).toEqual([true])

  // The settings window opens and reads the same store slowly; it only shows the ear.
  const settings = window({ settingsWindow: true, ear: run.ear, delayMs: 300 })
  await until(() => settings.container.textContent === "true/true")

  expect(run.calls).toEqual([true])
  expect(JSON.parse(stored.value).speech.heyRho).toBe(true)
  expect(settings.container.textContent).toBe("true/true")
  settings.dispose()
  main.dispose()
})

test("a window says at once whether it has a talk open, so one that comes back lets go of the talk it left", async () => {
  const run = fakeEar()
  const main = window({ settingsWindow: false, ear: run.ear })
  await until(() => run.talks.length > 0)

  expect(run.talks).toEqual([false])
  main.dispose()
})

// One Rho: the name said aloud reaches the same Rho as the phone button, with the same hands.
test("Hey Rho places a call with Rho", async () => {
  const run = fakeEar()
  const main = window({ settingsWindow: false, ear: run.ear })
  await until(() => run.calls.length > 0)
  run.say()

  expect(commands).toEqual(["voice.call"])
  main.dispose()
})
