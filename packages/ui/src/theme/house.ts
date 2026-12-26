import { contrastRatio, hexToOklch, hexToRgb, mixColors, oklchToHex, rgbToHex, shift, withAlpha } from "./color"
import type { ResolvedMode } from "./machine"
import tokens from "./rhobear-design/tokens.json"
import type { HexColor, ResolvedV2Theme } from "./types"

/** The lightness of the house's hue ramp, step 1 to 7 (rhobear-design tokens.css); step 5 is the fill itself. */
const RAMP = [0.962, 0.859, 0.756, 0.653, 0.55, 0.447, 0.344]

const LABELS: HexColor[] = ["#ffffff", "#1d1d1f", "#000000"]

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, as a theme file may write it. */
const isHex = (value: string | undefined): value is HexColor =>
  !!value && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)

/**
 * A theme's colours in the roles OpenRho's own screens are drawn with (`--rb-*`), so that a chosen theme colours the
 * left bar, the cards and the buttons too. Our own theme needs none of this: those roles are its source.
 */
export function houseRoles(tokens: ResolvedV2Theme, mode: ResolvedMode) {
  const values = { ...tokens }

  // A theme may set any string in `v2Overrides`, an rgba one too: a role that is no hex colour takes the fallback's.
  const hex = (...keys: [role: string, fallback: string]): HexColor => {
    for (const key of keys) {
      let value = values[key]

      for (let i = 0; i < 6 && value?.startsWith("var(--"); i++) value = values[value.slice(6, -1)]

      if (!isHex(value)) continue
      const { r, g, b } = hexToRgb(value)

      return rgbToHex(r, g, b)
    }

    return "#808080"
  }

  const night = mode === "dark"
  const soft = (color: HexColor) => withAlpha(color, night ? 0.2 : 0.13)
  const ground = hex("v2-background-bg-deep", night ? "v2-grey-1200" : "v2-grey-100")
  const press = hex("v2-background-bg-layer-03", night ? "v2-grey-800" : "v2-grey-300")
  const fill = hex("v2-background-bg-accent", "v2-blue-600")
  const accent = hex("v2-text-text-accent", "v2-blue-600")
  const ring = hex("v2-border-border-focus", "v2-blue-500")
  const faint = hex("v2-text-text-faint", night ? "v2-grey-500" : "v2-grey-600")
  const ink = hex("v2-text-text-base", night ? "v2-grey-50" : "v2-grey-1200")
  const muted = hex("v2-text-text-muted", night ? "v2-grey-300" : "v2-grey-700")

  // A theme's first layer is the page on most light themes; its second is then the card's step, where text still reads.
  const layer = hex("v2-background-bg-layer-01", night ? "v2-grey-1000" : "v2-grey-100")
  const layer2 = hex("v2-background-bg-layer-02", night ? "v2-grey-900" : "v2-grey-200")

  const card =
    layer !== ground
      ? layer
      : layer2 !== ground && contrastRatio(muted, layer2) >= 4.5 && contrastRatio(accent, layer2) >= 4.5
        ? layer2
        : mixColors(ground, ink, 0.03)

  const tints = {
    green: hex("v2-state-bg-success", night ? "v2-green-1200" : "v2-green-100"),
    amber: hex("v2-state-bg-warning", night ? "v2-yellow-1200" : "v2-yellow-100"),
    red: hex("v2-state-bg-danger", night ? "v2-red-1200" : "v2-red-100"),
    blue: hex("v2-state-bg-info", night ? "v2-blue-1200" : "v2-blue-200"),
  }

  // A state word must read on its own tint and on the page; where the theme's pair does not, the house's does.
  const houseState: Record<keyof typeof tints, HexColor> = {
    green: night ? "#8de4ab" : "#13703b",
    amber: night ? "#ffd187" : "#8b6213",
    red: night ? "#ff9e9e" : "#bd3d3d",
    blue: night ? "#9ad8ff" : "#1f6fae",
  }

  const state = (key: keyof typeof tints, token: string, fallback: string) => {
    const color = hex(`v2-state-fg-${token}`, fallback)

    return contrastRatio(color, ground) >= 4.5 && contrastRatio(color, tints[key]) >= 4.5 ? color : houseState[key]
  }

  const states = {
    green: state("green", "success", "v2-green-800"),
    amber: state("amber", "warning", "v2-yellow-800"),
    red: state("red", "danger", "v2-red-800"),
    blue: state("blue", "info", "v2-blue-800"),
  }

  const label = LABELS.find((label) => contrastRatio(label, fill) >= 4.5) ?? "#000000"
  const { c, h } = hexToOklch(fill)
  const ramp = RAMP.map((l, i) => [`ramp-${i + 1}`, i === 4 ? fill : oklchToHex({ l, c: i < 4 ? c * 0.6 : c, h })])

  return {
    ground,
    "ground-2": card,
    card,
    press,
    field: ground,
    line: "var(--v2-border-border-base)",
    glass: withAlpha(night ? card : ground, 0.82),
    "glass-edge": "var(--v2-border-border-base)",
    ink,
    muted,
    soft: faint,
    "on-accent": label,
    ...Object.fromEntries(ramp),
    accent,
    fill,
    "fill-hover": shift(fill, { l: -0.06 }),
    "fill-press": shift(fill, { l: -0.12 }),
    "fill-off": press,
    "fill-off-ink": faint,
    ring,
    focus: `0 0 0 2px ${ground}, 0 0 0 4px ${ring}`,
    picked: soft(accent),
    "picked-muted": muted,
    "accent-soft": soft(accent),
    "chip-on": soft(accent),
    own: fill,
    "own-ink": label,
    knob: label,
    // A chosen theme's buttons are flat, in its own colour: the metal is Black's.
    metal: "none",
    "metal-edge": "none",
    brush: "none",
    gleam: "transparent",
    work: accent,
    "work-soft": soft(accent),
    ...states,
    "green-soft": tints.green,
    "amber-soft": tints.amber,
    "red-soft": tints.red,
    "blue-soft": tints.blue,
    "dot-on": states.green,
    "dot-wait": states.amber,
    "dot-off": states.red,
    "dot-ask": states.blue,
  }
}

/**
 * Those roles as CSS inside `:root { }`: also for a part of the page that names its own light or night. One `:root` more
 * than the kit's palettes, so a chosen theme is never half painted over by Violet.
 */
export const houseCss = (tokens: ResolvedV2Theme, mode: ResolvedMode) =>
  block('&:root:root, &:root [data-theme="light"], &:root [data-theme="night"]', houseRoles(tokens, mode))

/** By day, after `houseCss`: a part that is always night, like the terminals, in the theme's own dark colours. */
export const houseNightCss = (dark: ResolvedV2Theme) => block('&:root [data-theme="night"]', houseRoles(dark, "dark"))

const block = (where: string, roles: ReturnType<typeof houseRoles>) =>
  `${where} {\n${Object.entries(roles)
    .map(([role, value]) => `  --rb-${role}: ${value};`)
    .join("\n")}\n}`

/** The names a theme file draws pressed, picked and linked things with, on the house's roles. Code keeps its colours. */
const BLACK = {
  "v2-background-bg-accent": "fill",
  "v2-text-text-accent": "accent",
  "v2-text-text-accent-hover": "accent",
  "v2-icon-icon-accent": "accent",
  "v2-icon-icon-accent-hover": "accent",
  "v2-border-border-focus": "ring",
  "surface-brand-base": "fill",
  "surface-brand-hover": "fill-hover",
  "text-on-brand-base": "on-accent",
  "text-on-brand-weak": "on-accent",
  "text-on-brand-weaker": "on-accent",
  "icon-on-brand-base": "on-accent",
  "surface-interactive-base": "accent-soft",
  "surface-interactive-hover": "accent-soft",
  "surface-interactive-weak": "accent-soft",
  "surface-interactive-weak-hover": "accent-soft",
  "text-interactive-base": "accent",
  "icon-interactive-base": "accent",
  "border-interactive-base": "ring",
  "border-interactive-hover": "ring",
  "border-interactive-active": "ring",
  "border-interactive-selected": "ring",
  "border-interactive-focus": "ring",
  "border-selected": "ring",
  "markdown-heading": "ink",
  "markdown-link": "accent",
  "markdown-strong": "ink",
  "markdown-list-item": "ink",
  "markdown-image": "accent",
  // A file name or a code word in the chat text, and the file a step names. Code blocks keep their colours.
  "v2-text-text-code-path": "ink",
  "v2-text-text-code-accent": "ink",
} as const

const WORK = { work: "var(--rb-ink)", "work-soft": "var(--rb-accent-soft)" }

const lines = (roles: Record<string, string>) =>
  Object.entries(roles)
    .map(([role, value]) => `  --rb-${role}: ${value};`)
    .join("\n")

/** What differs from what may already stand on the window: the rest is there. */
const over = (under: Record<string, string>[], roles: Record<string, string>) =>
  Object.fromEntries(Object.entries(roles).filter(([role, value]) => under.some((table) => table[role] !== value)))

/**
 * Our own theme inside `:root { }`. Its file is the Violet look; Black, the look a person starts with, puts the pressed
 * things on the house's roles. At night the roles stand on the window itself too: a dialog hangs beside the app's frame,
 * where nothing says night, and ink on the dark ground cannot be seen.
 */
export const ownCss = (mode: ResolvedMode) =>
  [
    ...(mode === "dark"
      ? [
          `&:root {\n${lines({ ...over([tokens.light], tokens.night), brush: "var(--rb-grain)" })}\n}`,
          `&:root[data-palette="violet"] {\n${lines({ ...over([tokens.light, tokens.night], tokens["violet-night"]), brush: "none" })}\n}`,
        ]
      : []),
    `&:root:not([data-palette="violet"]) {\n${Object.entries(BLACK)
      .map(([name, role]) => `  --${name}: var(--rb-${role});`)
      .join("\n")}\n}`,
    // An agent at work is ink in Black. The design files make it violet in every look, on the window and on a part that
    // names its own light or night.
    `&:root:not([data-palette="violet"]), &:root:not([data-palette="violet"]) [data-theme] {\n${lines(WORK)}\n}`,
  ].join("\n")
