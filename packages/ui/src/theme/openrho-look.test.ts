import { expect, test } from "bun:test"
import { contrastRatio } from "./color"
import { getThemeCss } from "./context"
import { houseCss, houseRoles } from "./house"
import { DEFAULT_THEME_ID } from "./machine"
import tokens from "./rhobear-design/tokens.json"
import theme from "./themes/openrho.json"
import graphite from "./themes/graphite.json"
import type { DesktopTheme, HexColor } from "./types"
import { resolveThemeVariantV2 } from "./v2/resolve"

// SAFETY: our own bundled theme file.
const ours = theme as DesktopTheme

const skin = resolveThemeVariantV2(
  // SAFETY: our own bundled theme file.
  (graphite as DesktopTheme).dark,
  true,
)

const table = (name: "light" | "night" | "violet-light" | "violet-night"): Record<string, string> => tokens[name]

test("the theme file is the Violet look, as the house pins it", () => {
  expect(DEFAULT_THEME_ID).toBe(theme.id)

  for (const [name, variant] of [
    ["violet-light", theme.light],
    ["violet-night", theme.dark],
  ] as const) {
    const role = table(name)
    expect(variant.palette.neutral).toBe(role["ground"]!)
    expect(variant.palette.ink).toBe(role["ink"]!)
    expect(variant.palette.primary).toBe(role["fill"]!)
    expect(variant.palette.interactive).toBe(role["accent"]!)
    expect(variant.v2Overrides["v2-background-bg-layer-01"]).toBe(role["card"]!)
    expect(variant.v2Overrides["v2-text-text-muted"]).toBe(role["muted"]!)
    expect(variant.v2Overrides["v2-background-bg-deep"]).toBe(role["ground"]!)
  }
})

test("Black is what the app opens with: its accent names follow the house, unless the person picked Violet", () => {
  for (const mode of ["light", "dark"] as const) {
    const css = getThemeCss(ours, mode).fullCss
    const black = css.split('&:root:not([data-palette="violet"]) {')[1]?.split("}")[0]

    for (const [name, role] of [
      ["v2-background-bg-accent", "fill"],
      ["v2-text-text-accent", "accent"],
      ["v2-icon-icon-accent", "accent"],
      ["v2-border-border-focus", "ring"],
      ["text-interactive-base", "accent"],
      ["markdown-link", "accent"],
      // A file name or a code word in the chat text, and the file a step names.
      ["v2-text-text-code-path", "ink"],
      ["v2-text-text-code-accent", "ink"],
    ])
      expect(black, `${mode} ${name}`).toContain(`--${name}: var(--rb-${role});`)

    // Code keeps its colors: Black is for what is pressed.
    expect(black).not.toContain("syntax")
  }
})

test("in Black an agent at work is ink, by day and by night", () => {
  for (const mode of ["light", "dark"] as const)
    expect(getThemeCss(ours, mode).fullCss, mode).toContain(
      '&:root:not([data-palette="violet"]), &:root:not([data-palette="violet"]) [data-theme] {\n  --rb-work: var(--rb-ink);\n  --rb-work-soft: var(--rb-accent-soft);\n}',
    )
})

// A dialog hangs beside the app's own frame, where no part of the page says that it is night: ink on the dark ground.
test("at night the whole window has the night's roles, in both palettes", () => {
  const css = getThemeCss(ours, "dark").fullCss
  const black = css.split("&:root {")[1]?.split("}")[0]
  const violet = css.split('&:root[data-palette="violet"] {')[1]?.split("}")[0]

  for (const [block, name] of [
    [black, "night"],
    [violet, "violet-night"],
  ] as const)
    for (const role of ["fill", "on-accent", "fill-off", "ring", "own", "knob", "ground", "ink"])
      expect(block, `${name} ${role}`).toContain(`--rb-${role}: ${table(name)[role]};`)

  expect(getThemeCss(ours, "light").fullCss).not.toContain("--rb-fill:")
})

test("a chosen theme gives every role a palette sets, and outranks the palette", () => {
  // SAFETY: houseRoles returns CSS strings; this test only reads the roles that are hex colours.
  const roles = houseRoles(skin, "dark") as Record<string, HexColor>

  const set = Object.keys(table("light")).filter(
    (role) => new Set([table("light")[role], table("violet-light")[role]]).size > 1,
  )

  expect(set).toContain("own")
  expect(set.filter((role) => !(role in roles))).toEqual([])
  expect(contrastRatio(roles["own-ink"]!, roles["own"]!)).toBeGreaterThanOrEqual(4.4)
  expect(contrastRatio(roles["knob"]!, roles["fill"]!)).toBeGreaterThanOrEqual(3)
  expect(houseCss(skin, "dark")).toStartWith("&:root:root,")
})
