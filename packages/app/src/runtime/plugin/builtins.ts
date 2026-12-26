import { builtins } from "@openrho/gui-plugins/renderer"
import type { Entry } from "@openrho/plugin/gui/host"
import { gitPlugin } from "@/openrho/git-page/plugin"

/** The plugins that ship with the app: the packages' own, and OpenRho's Git page beside Review. */
const shipped: Entry[] = [...builtins, gitPlugin]

export { shipped as builtins }

/** Dispatched in development with the re-evaluated built-in list after a plugin's files change. */
export const BUILTINS_UPDATED = "openrho:gui-plugins-updated"

// Accepting the list here keeps a plugin edit from reloading the window; hmr.tsx reloads that plugin.
if (import.meta.hot)
  import.meta.hot.accept("@openrho/gui-plugins/renderer", (module) => {
    const next: readonly Entry[] | undefined = module?.builtins

    if (next) window.dispatchEvent(new CustomEvent(BUILTINS_UPDATED, { detail: [...next, gitPlugin] }))
  })
