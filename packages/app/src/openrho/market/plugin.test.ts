import { expect, mock, test } from "bun:test"
import { createRoot } from "solid-js"
import type { PluginsRuntime } from "@/marketplace/live"
import type { T } from "../use-t"
import type { Plugins } from "./connectors"
import type { Parts } from "./parts"

// Bun 1.4.4 compiles TSX to runtime helpers it never imports. These are the names it generates; solid-js's own
// automatic runtime gives them the right shape, so a page can be mounted in a test.
const jsxRuntime = await import("solid-js/h/jsx-runtime")

Object.assign(globalThis, { jsx_w77yafs4: jsxRuntime.jsx, jsxs_eh6c78nj: jsxRuntime.jsxs })

const at = (path: string) => new URL("../../" + path, import.meta.url).pathname

const { dict } = await import(at("runtime/i18n/en.ts"))

const translate = (key: string, params: Record<string, string | number> = {}) => {
  // SAFETY: every key read here is in the English dictionary, which is the type's source.
  const text = (dict as Record<string, string>)[key] ?? key

  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]))
}

const t: T = Object.assign(translate, {
  count: (key: string, count: number, params: Record<string, string | number> = {}) =>
    translate(key + "." + (count === 1 ? "one" : "other"), { ...params, count }),
})

const language = await import(at("runtime/i18n/language.tsx"))

const platform = await import(at("runtime/platform/platform.tsx"))

mock.module(at("runtime/i18n/language.tsx"), () => ({
  ...language,
  useLanguage: () => ({ t, intl: () => "en-US", locale: () => "en" }),
}))

mock.module(at("runtime/platform/platform.tsx"), () => ({
  ...platform,
  usePlatform: () => ({ openExternal: () => {}, fetch: async () => new Response("{}") }),
}))

mock.module(at("openrho/use-folder.ts"), () => ({
  homeFolder: () => "/work",
  useFolder: () => () => "/work",
  useOpenChat: () => () => {},
  useNewChat: () => () => {},
}))

const { PluginPage } = await import(at("openrho/market/plugin.tsx"))

test("a change's error is dropped when its page opens and when it is left", () => {
  let cleared = 0

  const runtime: PluginsRuntime = {
    ready: () => true,
    error: () => undefined,
    retry: () => {},
    clearError: () => cleared++,
    state: () => "off",
    local: () => "off",
    busy: () => undefined,
    connect: async () => {},
    find: async () => undefined,
    added: () => [],
    remove: async () => {},
    signedIn: () => true,
    family: () => "off",
    addFamily: async () => {},
    removeFamily: async () => {},
    addLocal: async () => {},
    apps: {
      state: () => "off",
      connect: () => {},
      reopen: () => {},
      cancel: () => {},
      disconnect: () => {},
      error: () => undefined,
    },
    removeLocal: async () => {},
  }

  // SAFETY: the page reads only plugins.runtime.
  const plugins = { runtime } as Plugins
  // SAFETY: the page reads Parts only for a drive item, which this item is not.
  const parts = {} as Parts

  const dispose = createRoot((stop) => {
    PluginPage({
      item: { kind: "family", id: "imagine" },
      from: "front",
      header: document.createTextNode("head"),
      plugins,
      parts,
      navigate: () => {},
      close: () => {},
      back: () => {},
    })

    return stop
  })

  expect(cleared).toBe(1)

  dispose()
  expect(cleared).toBe(2)
})
