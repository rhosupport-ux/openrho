import type { IconProps } from "@openrho/ui/icon"
import type { useLanguage } from "@/runtime/i18n/language"
import type { SettingsProjectTab, SettingsRootTab } from "./surface"

export const pageIcons = {
  general: "sliders",
  appearance: "appearance",
  notifications: "notifications",
  shortcuts: "keyboard",
  voice: "waveform",
  projects: "folder",
  workspaces: "outline-worktree",
  "memory-disk": "folder",
  providers: "providers",
  models: "models",
  roles: "outline-brain",
  secrets: "lock",
  guard: "shield",
  servers: "server",
  experimental: "flask",
  about: "info",
  meet: "help",
  languages: "code",
} as const satisfies Record<SettingsRootTab | SettingsProjectTab, IconProps["name"]>

export const pageLabels = {
  general: "settings.tab.preferences",
  appearance: "openrho.look",
  notifications: "settings.tab.notifications",
  shortcuts: "settings.shortcuts.title",
  voice: "settings.tab.voice",
  projects: "settings.tab.projects",
  workspaces: "settings.tab.workspaces",
  "memory-disk": "openrho.memoryDisk.title",
  providers: "settings.providers.title",
  models: "settings.models.title",
  roles: "settings.roles.title",
  secrets: "settings.tab.secrets",
  guard: "openrho.guard.tab",
  servers: "settings.section.server",
  experimental: "settings.tab.experimental",
  about: "settings.tab.about",
  meet: "openrho.meet",
  languages: "openrho.project.languages",
} as const satisfies Record<SettingsRootTab | SettingsProjectTab, Parameters<ReturnType<typeof useLanguage>["t"]>[0]>
