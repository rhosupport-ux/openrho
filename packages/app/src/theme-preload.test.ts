import { beforeEach, describe, expect, test } from "bun:test"

const src = await Bun.file(new URL("../public/oc-theme-preload.js", import.meta.url)).text()

// The default theme is OpenRho; the preload paints its ground before the bundle loads, so read it from the theme.
const openrho = await Bun.file(new URL("../../ui/src/theme/themes/openrho.json", import.meta.url)).json()

const light = openrho.light.overrides["background-base"]

const dark = openrho.dark.overrides["background-base"]

const run = () => Function(src)()

const setSystemDark = (matches: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    // SAFETY: the preload script only reads `matches` from the media query result.
    value: () => ({ matches }) as MediaQueryList,
    configurable: true,
  })

beforeEach(() => {
  document.head.innerHTML = ""
  document.documentElement.removeAttribute("data-theme")
  document.documentElement.removeAttribute("data-color-scheme")
  document.documentElement.removeAttribute("data-palette")
  document.documentElement.style.removeProperty("background-color")
  localStorage.clear()
  setSystemDark(false)
})

describe("theme preload", () => {
  test.each([
    { stored: undefined, systemDark: false, scheme: "light", background: light },
    { stored: "dark", systemDark: false, scheme: "dark", background: dark },
    { stored: "light", systemDark: true, scheme: "light", background: light },
    { stored: "system", systemDark: true, scheme: "dark", background: dark },
  ])(
    "paints the default theme in $scheme for stored scheme $stored (system dark: $systemDark)",
    ({ stored, systemDark, scheme, background }) => {
      setSystemDark(systemDark)

      if (stored) localStorage.setItem("openrho-color-scheme", stored)
      run()

      expect(document.documentElement.dataset.theme).toBe("openrho")
      expect(document.documentElement.dataset.colorScheme).toBe(scheme)
      expect(document.documentElement.style.backgroundColor).toBe(background)
    },
  )

  test("a person who picked Violet sees Violet from the first paint; everyone else Black", () => {
    run()
    expect(document.documentElement.dataset.palette).toBeUndefined()

    localStorage.setItem("openrho-palette", "violet")
    run()
    expect(document.documentElement.dataset.palette).toBe("violet")
  })

  test.each([
    { scheme: undefined, key: "openrho-theme-css-light", css: "--background-base:#fff;", expected: "light" },
    { scheme: "dark", key: "openrho-theme-css-dark", css: "--background-base:#010203;", expected: "dark" },
  ])("restores the cached $expected css of a custom theme", ({ scheme, key, css, expected }) => {
    localStorage.setItem("openrho-theme-id", "nightowl")

    if (scheme) localStorage.setItem("openrho-color-scheme", scheme)
    localStorage.setItem(key, css)
    run()

    expect(document.documentElement.dataset.theme).toBe("nightowl")
    expect(document.documentElement.dataset.colorScheme).toBe(expected)
    expect(document.getElementById("oc-theme-preload")?.textContent).toContain(css)
  })

  test.each([
    { scheme: "light", cached: "#f6f8fa" },
    { scheme: "dark", cached: "#04060b" },
  ])("paints a custom theme's cached $scheme background", ({ scheme, cached }) => {
    localStorage.setItem("openrho-theme-id", "github")
    localStorage.setItem("openrho-color-scheme", scheme)
    localStorage.setItem(`openrho-theme-bg-${scheme}`, cached)
    run()

    expect(document.documentElement.style.backgroundColor).toBe(cached)
  })

  test("falls back to the default background when a custom theme has none cached", () => {
    localStorage.setItem("openrho-theme-id", "github")
    localStorage.setItem("openrho-color-scheme", "dark")
    run()

    expect(document.documentElement.style.backgroundColor).toBe(dark)
  })

  test("ignores a cached background on the default theme", () => {
    localStorage.setItem("openrho-color-scheme", "dark")
    localStorage.setItem("openrho-theme-bg-dark", "#04060b")
    run()

    expect(document.documentElement.style.backgroundColor).toBe(dark)
  })
})
