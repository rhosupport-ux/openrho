import { expect, test } from "bun:test"
import { selectTheme, selectThemeMode, supportsThemeMode, themeModes } from "@openrho/theme/tui"
import { getOpenRhoClassicTheme } from "../../../src/theme"

test("selects complete light and dark themes independently", () => {
  const light = selectTheme(getOpenRhoClassicTheme(), "light")
  const dark = selectTheme(getOpenRhoClassicTheme(), "dark")
  expect(selectTheme(getOpenRhoClassicTheme())).toEqual(light)
  expect(light.hue).toEqual(getOpenRhoClassicTheme().light.hue)
  expect(dark.text).toEqual(getOpenRhoClassicTheme().base.text)
  expect(dark.hue).toEqual(getOpenRhoClassicTheme().dark.hue)
  expect(selectThemeMode(getOpenRhoClassicTheme(), "dark")).toEqual({ theme: dark, mode: "dark" })
})

test("selects the available mode when the requested mode is missing", () => {
  const lightOnly = { base: getOpenRhoClassicTheme().base, light: getOpenRhoClassicTheme().light } as const
  const darkOnly = { base: getOpenRhoClassicTheme().base, dark: getOpenRhoClassicTheme().dark } as const

  expect(themeModes(lightOnly)).toEqual(["light"])
  expect(themeModes(darkOnly)).toEqual(["dark"])
  expect(supportsThemeMode(lightOnly, "light")).toBeTrue()
  expect(supportsThemeMode(lightOnly, "dark")).toBeFalse()
  expect(selectThemeMode(lightOnly, "dark")).toEqual({ theme: selectTheme(getOpenRhoClassicTheme(), "light"), mode: "light" })
  expect(selectThemeMode(darkOnly, "light")).toEqual({ theme: selectTheme(getOpenRhoClassicTheme(), "dark"), mode: "dark" })
})
