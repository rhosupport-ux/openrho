import { makeEventListener } from "@solid-primitives/event-listener"
import { inOrbBar } from "@/runtime/orb-bar"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettingsSurface } from "./surface"
import type { SettingsRootTab } from "./surface"

export const settingsOpenCommand = { id: "settings.open", keybind: "mod+comma" }

export const settingsOpenWindowCommand = { id: "settings.openWindow", keybind: "mod+shift+comma" }

export function useSettingsDialog(defaultValue?: SettingsRootTab) {
  const settings = useSettingsSurface()

  return () => settings.open(defaultValue)
}

export function useSettingsCommand() {
  const command = useCommand()
  const language = useLanguage()
  const show = useSettingsDialog()
  // For the talk's card, which stands above the Settings pages and cannot open them itself.
  const showVoice = useSettingsDialog("voice")
  const openWindow = useSettingsOpenWindowOptions()
  const surface = useSettingsSurface()

  // The orb's own menu asks for a page from outside the app.
  if (inOrbBar)
    makeEventListener<{ "orb:settings": CustomEvent<SettingsRootTab> }>(window, "orb:settings", (event) =>
      surface.open(event.detail),
    )

  command.register("settings", () => [
    {
      ...settingsOpenCommand,
      title: language.t("command.settings.open"),
      category: language.t("command.category.settings"),
      onSelect: show,
    },
    {
      id: "settings.voice",
      title: language.t("openrho.talk.settings"),
      category: language.t("command.category.settings"),
      onSelect: showVoice,
    },
    ...openWindow(),
  ])

  return show
}

/** Registers the shortcut that pops inline Settings into its own window. */
export function useSettingsOpenWindowCommand() {
  const command = useCommand()
  const openWindow = useSettingsOpenWindowOptions()

  command.register("settings.openWindow", openWindow)
}

function useSettingsOpenWindowOptions() {
  const language = useLanguage()
  const settings = useSettingsSurface()

  return () =>
    settings.canPopOut()
      ? [
          {
            ...settingsOpenWindowCommand,
            title: language.t("command.settings.openWindow"),
            category: language.t("command.category.settings"),
            onSelect: () => void settings.popOut(),
          },
        ]
      : []
}
