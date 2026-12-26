import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { cliName } from "@openrho/util/brand"
import { DESKTOP_NATIVE_ENGLISH } from "@/runtime/i18n/desktop-native"

// The desktop app is OpenRho to the customer. OpenCode is named only in the credit to the project OpenRho is built on,
// and where it is meant: the other program on this computer whose settings hold the person's keys.
const OPENRHO_SERVICES = new Set([
  "settings.about.trademark",
  "openrho.keys.found.opencode",
  "openrho.keys.found.opencode.models.one",
  "openrho.keys.found.opencode.models.other",
])

const i18n = path.join(import.meta.dir, "../runtime/i18n")

const src = path.join(import.meta.dir, "..")

const renderer = path.join(import.meta.dir, "../../../desktop/src/renderer")

// Every language's strings: the files that export a dict.
const languages = fs
  .readdirSync(i18n)
  .filter(
    (file) => /^[a-z]+\.ts$/.test(file) && fs.readFileSync(path.join(i18n, file), "utf8").includes("export const dict"),
  )

const locales = languages

/** The strings that still name OpenCode, its command, or Builds (OpenRho's name before 12-11), by key. */
const oldBrand = (dict: Record<string, string>) =>
  Object.entries(dict)
    .filter(
      ([key, value]) =>
        !OPENRHO_SERVICES.has(key) && /OpenCode|opencode\.ai|\bopencode (pair|service)\b|\bBuilds\b/.test(value),
    )
    .map(([key]) => key)

/**
 * The strings that drop a name English writes (OpenRho or a rho command), as "key: name". A language can spell OpenCode
 * in its own script, which no pattern catches, so each must carry English's names in Latin letters instead.
 */
const unnamed = (english: Record<string, string>, dict: Record<string, string>) =>
  Object.entries(english).flatMap(([key, value]) =>
    ["OpenRho", "rho pair", "rho service"].flatMap((name) =>
      value.includes(name) && key in dict && !String(dict[key]).includes(name) ? [`${key}: ${name}`] : [],
    ),
  )

describe("the OpenRho name", () => {
  test.each(locales)("%s names OpenRho, never OpenCode", async (file) => {
    const { dict } = await import(path.join(i18n, file))

    expect(oldBrand(dict)).toEqual([])
  })

  test.each(locales)("%s names OpenRho and rho's commands where English does", async (file) => {
    const { dict } = await import(path.join(i18n, file))
    const english: Record<string, string> = (await import(path.join(i18n, "en.ts"))).default

    expect(unnamed(english, dict)).toEqual([])
  })

  // The connect screen's lines tell people which command to run, so this PR carries them whole in every language: a
  // line half renamed would name rho's command next to OpenCode.
  test.each(languages)("%s's connect lines name rho's commands, never OpenCode's", async (file) => {
    const { dict } = await import(path.join(i18n, file))
    const english: Record<string, string> = (await import(path.join(i18n, "en.ts"))).default

    const lines: Record<string, string> = {}

    for (const [key, value] of Object.entries(english)) {
      if (/\brho (pair|service)\b/.test(value) && key in dict) lines[key] = String(dict[key])
    }

    expect(Object.keys(lines).length).toBeGreaterThan(0)
    expect(oldBrand(lines)).toEqual([])
    expect(unnamed(english, lines)).toEqual([])
  })

  // OpenCode's own products (its Go plan, Console, Zen and free models) are not OpenRho's and are not in the app at all.
  test.each(locales)("%s names none of OpenCode's products", async (file) => {
    const { dict } = await import(path.join(i18n, file))

    expect(
      Object.entries(dict).flatMap(([key, value]) =>
        /OpenCode (Go|Console|Zen|Free)|OpenRho (Go|Console|Zen)\b/.test(String(value)) ? [`${key}: ${value}`] : [],
      ),
    ).toEqual([])
  })

  test.each(languages)("%s's About page names OpenRho", async (file) => {
    const { dict } = await import(path.join(i18n, file))
    const about: Record<string, string> = {}

    for (const [key, value] of Object.entries(dict)) {
      if (key.startsWith("settings.about.")) about[key] = String(value)
    }

    expect(oldBrand(about)).toEqual([])
    // The About link goes to rhobear.ai, so its label says rhobear.ai too, in any script (bidi isolates allowed).
    expect(about["settings.about.website"]?.replace(/[\u2066-\u2069]/g, "") ?? "rhobear.ai").toBe("rhobear.ai")

    // The credit to OpenCode is a legal line: every language shows English's until it is translated, never
    // OpenCode's old trademark claim.
    if (file !== "en.ts") expect(about).not.toHaveProperty(["settings.about.trademark"])
  })

  test("the native menus and dialogs name OpenRho", () => {
    expect(oldBrand(DESKTOP_NATIVE_ENGLISH)).toEqual([])
  })

  test("the window's title is OpenRho", () => {
    expect(fs.readFileSync(path.join(src, "app.tsx"), "utf8")).toContain("<Title>OpenRho</Title>")
    expect(fs.readFileSync(path.join(renderer, "index.html"), "utf8")).toContain("<title data-sm>OpenRho</title>")
  })

  // identity.test.ts holds the names themselves (OpenRho, OpenRho Beta, OpenRho Dev); this holds every native window
  // to them, so none spells its own title.
  test("every native window's title is the app's name from its identity", () => {
    const main = path.join(renderer, "../main")
    const windows = path.join(main, "windows")

    const titled = screens(windows).flatMap((file) =>
      [...fs.readFileSync(path.join(windows, file), "utf8").matchAll(/\btitle: ([^,\n]+)/g)].map((match) => match[1]),
    )

    expect(titled.length).toBeGreaterThan(0)
    expect(new Set(titled)).toEqual(new Set(["APP_NAME"]))
    expect(fs.readFileSync(path.join(main, "constants.ts"), "utf8")).toContain(
      "export const APP_NAME = identity.appName",
    )
  })
})

/** Every screen file under `dir`, relative to it; tests and lab stories are not screens. */
const screens = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|lab|standalone\.lab)\.tsx?$/.test(file))

describe("the OpenRho mark", () => {
  // The design submodule is pinned to a commit that still holds the old tile; the app's copy is the current one.
  test("no screen takes the app tile from the design submodule", () => {
    const found = screens(src).filter((file) =>
      fs.readFileSync(path.join(src, file), "utf8").includes("vendor/rhobear-design/marks/rhobear-claw-key"),
    )

    expect(found).toEqual([])
  })

  test("no screen draws OpenCode's logo or wordmark, or loads its icon", () => {
    const files = [
      ...screens(src).map((file) => ({ name: file, at: path.join(src, file) })),
      ...screens(renderer).map((file) => ({ name: `desktop/${file}`, at: path.join(renderer, file) })),
    ]

    const found = files.flatMap((file) =>
      /from "@openrho\/ui\/(logo|wordmark)"|opencode\.ai\/favicon/.test(fs.readFileSync(file.at, "utf8"))
        ? [file.name]
        : [],
    )

    expect(found).toEqual([])
  })
})

describe("the CLI's name", () => {
  // The connect screen builds its command from cliName while every language writes it out, so the two must agree.
  test("the connect screen's command is the one every language tells people to run", async () => {
    const english: Record<string, string> = (await import(path.join(i18n, "en.ts"))).default

    expect(english["server.connect.scan.description"]).toContain(`${cliName} pair`)
    expect(english["server.connect.scan.invalid"]).toContain(`${cliName} pair`)
  })

  // The desktop's Install CLI says which command it put on the PATH; that name comes from where it installed it,
  // never from a string, so no language can name a command that isn't there.
  test.each(locales)("%s names the installed command from its path", async (file) => {
    const { dict } = await import(path.join(i18n, file))
    const message = dict["desktop.cli.installed.message"] ?? DESKTOP_NATIVE_ENGLISH["desktop.cli.installed.message"]

    expect(message).toContain("{{command}}")
    expect(message).not.toMatch(/['‘“„«「]opencode2?['’”»」]/)
  })

  test("the native strings name the installed command from its path", () => {
    expect(DESKTOP_NATIVE_ENGLISH["desktop.cli.installed.message"]).toContain("{{command}}")
  })

  test("no screen spells a command with OpenCode's binary; they read the CLI's name", () => {
    const found = screens(src).filter((file) =>
      /\bopencode (pair|service|web)\b/.test(fs.readFileSync(path.join(src, file), "utf8")),
    )

    expect(found).toEqual([])
  })
})
