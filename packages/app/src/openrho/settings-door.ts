import { createSignal } from "solid-js"
import { isRootTab, type SettingsView } from "@/settings/route"

const [asked, setAsked] = createSignal<SettingsView>()

/** The page of Settings a link in a chat asked for; the shell opens it, as it does a place of the left bar. */
export const askedSettingsPage = asked

/**
 * The page of Settings a link names, or undefined for every other link: `/settings/appearance`, or
 * `/settings/general/settings-language` for one row of it. The agent answers with such an address, and this is the one
 * place that knows how to read it. A path, not the window's own `?tab=`: a chat takes every local link for a file's
 * and drops what follows the `?`.
 */
export function settingsDoor(href: string): SettingsView | undefined {
  // Only the window's own absolute path, so a file named `settings` in a sentence stays a file.
  const [, tab, target] = /^\/settings(?:\/([a-z]+)(?:\/([a-z-]+))?)?$/.exec(href) ?? []

  if (tab === undefined) return href === "/settings" ? { type: "root", tab: "general" } : undefined

  if (!isRootTab(tab)) return

  return target === undefined ? { type: "root", tab } : { type: "root", tab, target }
}

/** Asks the shell to open the page of Settings a link names. False for every other link, which the app's own take. */
export function openSettingsDoor(href: string) {
  const view = settingsDoor(href)

  if (!view) return false

  setAsked({ ...view })

  return true
}
