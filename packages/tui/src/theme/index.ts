import {
  migrateV1,
  migrateV1NewDesigns,
  parseThemeDocument,
  type ThemeDocument,
  type ModeDefinition,
} from "@openrho/theme/tui"
import { resolveThemeColors } from "./resolve"
import { DEFAULT_THEMES, type Theme, type ThemeV1Json } from "./v1"
import openrhoClassic from "./assets/v2/openrho-classic.json" with { type: "json" }
import openrho from "./assets/v2/openrho.json" with { type: "json" }
import rhobear from "./assets/v2/rhobear.json" with { type: "json" }
import skins from "./assets/v2/skins.json" with { type: "json" }

export { DEFAULT_THEMES, type Theme, type ThemeV1Json } from "./v1"

export type ThemeDocumentSource = Record<string, unknown>

let customThemes: Record<string, ThemeDocumentSource> = {}
let systemTheme: ThemeDocumentSource | undefined
const listeners = new Set<(themes: Record<string, ThemeDocumentSource>) => void>()
const parsed = { current: new WeakMap<object, ThemeDocument>(), newDesigns: new WeakMap<object, ThemeDocument>() }
type BothModes = ThemeDocument & {
  readonly light: ModeDefinition
  readonly dark: ModeDefinition
}
let openrhoTheme: BothModes | undefined
let openrhoClassicTheme: BothModes | undefined
let rhobearTheme: BothModes | undefined
let skinThemes: Record<string, BothModes> | undefined

/** rho starts in the RHOBEAR house theme; the OpenRho themes stay in the list. */
export const DEFAULT_THEME = "rhobear"

/** The RHOBEAR house theme (rhobear-design tokens, light and night). */
export function getRhobearTheme() {
  rhobearTheme ??= parseThemeDocument(rhobear, "rhobear") as BothModes
  return rhobearTheme
}

/**
 * Our other skins (Violet, Graphite, Pink and Clear colors, as in the app): the house theme in other colours. The house's
 * own accent is black by day and silver at night; a skin's accent is its purple scale.
 */
export function getSkinThemes() {
  skinThemes ??= Object.fromEntries(
    Object.entries({ violet: { light: {}, dark: {} }, ...skins }).map(([id, hues]) => {
      const mode = (name: "light" | "dark") => ({
        ...rhobear[name],
        hue: { ...rhobear[name].hue, accent: "$hue.purple", interactive: "$hue.purple", ...hues[name] },
      })

      return [id, parseThemeDocument({ ...rhobear, light: mode("light"), dark: mode("dark") }, id) as BothModes]
    }),
  )
  return skinThemes
}

/** The default "openrho" theme. */
export function getOpenRhoTheme() {
  openrhoTheme ??= parseThemeDocument(openrho, "openrho") as BothModes
  return openrhoTheme
}

/** The previous "openrho" theme, offered as "openrho-classic". */
export function getOpenRhoClassicTheme() {
  openrhoClassicTheme ??= parseThemeDocument(openrhoClassic, "openrho-classic") as BothModes
  return openrhoClassicTheme
}

function listThemes(): Record<string, ThemeDocumentSource> {
  // Priority: defaults < custom files < generated system.
  const themes: Record<string, ThemeDocumentSource> = {
    ...DEFAULT_THEMES,
    openrho: getOpenRhoTheme(),
    "openrho-classic": getOpenRhoClassicTheme(),
    rhobear: getRhobearTheme(),
    ...getSkinThemes(),
    ...customThemes,
  }
  return {
    ...themes,
    system: systemTheme ?? themes.system ?? themes[DEFAULT_THEME],
  }
}

function syncThemes() {
  const themes = listThemes()
  for (const listener of listeners) listener(themes)
}

export function allThemes() {
  return listThemes()
}

export function isThemeSource(source: unknown): source is ThemeDocumentSource {
  if (typeof source !== "object" || source === null || Array.isArray(source)) return false
  return "theme" in source || "base" in source
}

export function parseTheme(source: ThemeDocumentSource, name = "theme", options: { newDesigns?: boolean } = {}) {
  const cache = options.newDesigns ? parsed.newDesigns : parsed.current
  const cached = cache.get(source)
  if (cached) return cached

  const migrate = options.newDesigns ? migrateV1NewDesigns : migrateV1
  const document = "theme" in source ? migrate(source as ThemeV1Json) : parseThemeDocument(source, name)

  cache.set(source, document)
  return document
}

export function subscribeThemes(listener: (themes: Record<string, ThemeDocumentSource>) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setCustomThemes(themes: Record<string, unknown>) {
  customThemes = Object.fromEntries(
    Object.entries(themes).filter((entry): entry is [string, ThemeDocumentSource] => isThemeSource(entry[1])),
  )
  syncThemes()
}

export function setSystemTheme(theme: ThemeDocumentSource | undefined) {
  systemTheme = theme
  syncThemes()
}

export function hasTheme(name: string) {
  if (!name) return false
  return allThemes()[name] !== undefined
}

export function resolveTheme(theme: ThemeV1Json, mode: "dark" | "light"): Theme {
  const resolved = resolveThemeColors(theme, mode)
  return {
    ...resolved.theme,
    _hasSelectedListItemText: resolved.hasSelectedListItemText,
    thinkingOpacity: resolved.thinkingOpacity,
  }
}
