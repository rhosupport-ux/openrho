import { earlierSpecifier } from "@openrho/plugin/legacy-name"
import { ensurePluginRuntime, provides } from "@openrho/plugin/runtime"
import { Plugin, PluginContextProvider, usePlugin } from "@openrho/plugin/tui"
import { ensureRuntimePluginSupport } from "@opentui/solid/runtime-plugin-support/configure"

ensurePluginRuntime()
const tui = { Plugin, PluginContextProvider, usePlugin }
const earlier = earlierSpecifier("@openrho/plugin/tui", "@openrho/")

ensureRuntimePluginSupport({
  additional: {
    "@openrho/plugin/tui": tui,
    ...(earlier ? { [earlier]: tui } : {}),
  },
  preserve: provides,
})
