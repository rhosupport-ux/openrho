import { expect, test } from "bun:test"
import { contrastRatio, hexToOklch, hexToRgb } from "./color"
import { getThemeCss } from "./context"
import { houseCss, houseRoles } from "./house"
import type { DesktopTheme, HexColor } from "./types"
import { resolveThemeVariantV2 } from "./v2/resolve"
import { readdirSync, readFileSync } from "node:fs"

const folder = new URL("./themes/", import.meta.url)

const readTheme = (file: string) => {
  // SAFETY: our own bundled theme files.
  return JSON.parse(readFileSync(new URL(file, folder), "utf8")) as DesktopTheme
}

const themes = readdirSync(folder)
  .filter((file) => file.endsWith(".json"))
  .map(readTheme)

const modes = ["light", "dark"] as const

const roles = (theme: DesktopTheme, mode: (typeof modes)[number]) => {
  // SAFETY: houseRoles returns CSS strings; these tests only read the roles that are hex colours.
  return houseRoles(resolveThemeVariantV2(theme[mode], mode === "dark"), mode) as Record<string, HexColor>
}

const named = (id: string) => themes.find((theme) => theme.id === id)!

test("every theme gives OpenRho's own screens its colours, readable", () => {
  for (const theme of themes)
    for (const mode of modes) {
      const role = roles(theme, mode)
      const where = `${theme.id} ${mode}`

      expect(contrastRatio(role["ink"]!, role["ground"]!), where).toBeGreaterThan(4.5)
      expect(contrastRatio(role["on-accent"]!, role["fill"]!), where).toBeGreaterThan(4.4)
      expect(role["ramp-5"], where).toBe(role["fill"]!)

      for (const key of ["green", "amber", "red", "blue"] as const) {
        expect(contrastRatio(role[key]!, role["ground"]!), `${where} ${key} on ground`).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(role[key]!, role[`${key}-soft`]!), `${where} ${key} on its tint`).toBeGreaterThanOrEqual(
          4.5,
        )
      }
    }
})

// The app's cards are solid with no shadow (rhobear-design/tokens.css), so a card the page's colour is no card.
test("every theme keeps the app's own cards apart from the page", () => {
  for (const theme of themes)
    for (const mode of modes) {
      const role = roles(theme, mode)
      const where = `${theme.id} ${mode}`

      expect(role["card"], where).not.toBe(role["ground"])
      expect(contrastRatio(role["ink"]!, role["card"]!), `${where} ink on card`).toBeGreaterThan(4.5)
    }
})

// A light theme's page is its lightest surface: the card steps away from it without taking the page's own text below 4:1.
test("a light theme's card keeps the page's own text readable", () => {
  for (const theme of themes) {
    const role = roles(theme, "light")
    const where = `${theme.id} light`

    for (const key of ["muted", "accent"] as const)
      expect(contrastRatio(role[key]!, role["card"]!), `${where} ${key} on card`).toBeGreaterThan(4)
  }
})

test("graphite is grey, pink is pink by day, and both read well", () => {
  for (const mode of modes) {
    const grey = roles(named("graphite"), mode)

    for (const key of ["ground", "card", "press", "ink", "fill"])
      expect(hexToOklch(grey[key]!).c, key).toBeLessThan(0.002)
  }

  const pink = roles(named("pink"), "light")

  expect(pink["ground"]).not.toBe("#ffffff")
  expect(Math.round(hexToOklch(pink["fill"]!).h)).toBeWithin(345, 360)

  for (const id of ["graphite", "pink", "clear"])
    for (const mode of modes) {
      const role = roles(named(id), mode)

      for (const ground of ["ground", "card"]) {
        expect(contrastRatio(role["ink"]!, role[ground]!), `${id} ${mode} ink`).toBeGreaterThan(7)

        for (const key of ["muted", "accent", "green", "amber", "red", "blue"])
          expect(contrastRatio(role[key]!, role[ground]!), `${id} ${mode} ${key} on ${ground}`).toBeGreaterThanOrEqual(
            4.5,
          )

        for (const key of ["green", "amber", "red", "blue"])
          expect(
            contrastRatio(role[key]!, role[`${key}-soft`]!),
            `${id} ${mode} ${key} on its tint`,
          ).toBeGreaterThanOrEqual(4.5)
      }
    }
})

// How a colour looks to people who see colours badly: Machado, Oliveira, Fernandes 2009, at full strength.
const SEEN = {
  "red-weak": [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  "green-weak": [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  "blue-weak": [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}

const line = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)

function lab(hex: HexColor, seen: number[][]) {
  const { r, g, b } = hexToRgb(hex)

  // SAFETY: each entry in SEEN is a 3x3 matrix.
  const [R, G, B] = seen.map((row) =>
    Math.min(1, Math.max(0, row[0]! * line(r) + row[1]! * line(g) + row[2]! * line(b))),
  ) as [number, number, number]

  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

test("Clear colors: done, queued and failed stay apart for everybody", () => {
  for (const mode of modes) {
    const role = roles(named("clear"), mode)

    for (const [eyes, seen] of Object.entries(SEEN))
      for (const [a, b] of [
        ["green", "amber"],
        ["amber", "red"],
        ["green", "red"],
      ] as const)
        expect(
          Math.hypot(...lab(role[a]!, seen).map((v, i) => v - lab(role[b]!, seen)[i]!)),
          `${mode} ${eyes} ${a} ${b}`,
        ).toBeGreaterThan(0.12)
  }
})

// Needs you is its own state: it must stay apart from every other state for the same eyes.
test("Clear colors keeps needs you apart from the other states", () => {
  for (const mode of modes) {
    const role = roles(named("clear"), mode)

    const colours = {
      done: role["green"]!,
      queued: role["amber"]!,
      failed: role["red"]!,
      "needs-you": role["blue"]!,
      stopped: role["muted"]!,
    }

    for (const [eyes, seen] of Object.entries(SEEN))
      for (const other of ["done", "queued", "failed", "stopped"] as const)
        expect(
          Math.hypot(...lab(colours["needs-you"], seen).map((v, i) => v - lab(colours[other], seen)[i]!)),
          `${mode} ${eyes} needs-you ${other}`,
        ).toBeGreaterThan(0.12)
  }
})

// v2Overrides accepts any string, including an rgba accent; houseRoles must not slice it into invalid CSS.
test("a custom theme's rgba accent does not become invalid house CSS", () => {
  const openrho = named("openrho")

  const custom: DesktopTheme = {
    ...openrho,
    id: "custom",
    light: {
      ...openrho.light,
      v2Overrides: { ...openrho.light.v2Overrides, "v2-background-bg-accent": "rgba(109, 91, 208, 0.9)" },
    },
  }

  const tokens = resolveThemeVariantV2(custom.light, false)
  const role = houseRoles(tokens, "light")
  const blue = tokens["v2-blue-600"]

  expect(blue).toMatch(/^#[0-9a-fA-F]{6,8}$/)
  expect(role["fill"]).toBe(String(blue).slice(0, 7))
  expect(role["ramp-5"]).toBe(role["fill"])
  expect(houseCss(tokens, "light")).toContain(`--rb-fill: ${role["fill"]};`)
})

test("a part that is always night takes the theme's own dark colours in the day", () => {
  const theme = named("oc-2")
  const css = getThemeCss(theme, "light").fullCss
  const night = css.slice(css.lastIndexOf('&:root [data-theme="night"] {'))

  expect(night).toContain(`--rb-ink: ${roles(theme, "dark")["ink"]};`)
  expect(night).not.toContain(`--rb-ink: ${roles(theme, "light")["ink"]};`)
})

test("a theme may write its colours short", () => {
  const openrho = named("openrho")
  const light = { ...openrho.light, v2Overrides: { ...openrho.light.v2Overrides, "v2-background-bg-deep": "#fed" } }

  expect(houseRoles(resolveThemeVariantV2(light, false), "light")["ground"]).toBe("#ffeedd")
})

// houseRoles is only useful when the theme provider puts it in the page's CSS for every theme but ours.
test("the theme provider's CSS carries the house roles for a theme that is not ours", () => {
  const theme = named("oc-2")
  const role = roles(theme, "light")
  const css = getThemeCss(theme, "light").fullCss

  expect(css).toContain(`--rb-card: ${role["card"]};`)
  expect(css).toContain(`--rb-amber: ${role["amber"]};`)
})
