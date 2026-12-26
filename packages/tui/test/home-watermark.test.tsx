import { expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { orbPalette, orbTier, supportsBraille } from "../src/component/home-watermark"
import { tint } from "../src/theme/color"
import { createAppFixture } from "./fixture/app"
import { directory, json } from "./fixture/tui-client"

const braille = /[\u2801-\u28ff]/
const artID = "home.orb-watermark"

function simulateBrailleTerminal() {
  const overrides = { TERM: "xterm-256color", NO_COLOR: undefined, LC_ALL: "C.UTF-8", WT_SESSION: "test" }
  const entries = Object.entries(overrides)
  const saved = entries.map(([name]) => [name, process.env[name]] as const)
  for (const [name, value] of entries) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  return {
    [Symbol.dispose]() {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    },
  }
}

test("selects art that fits the home pane", () => {
  expect(orbTier(120, 36)?.name).toBe("regular")
  expect(orbTier(100, 34)?.name).toBe("regular")
  expect(orbTier(100, 33)?.name).toBe("compact")
  expect(orbTier(80, 24)?.name).toBe("compact")
  expect(orbTier(120, 21)).toBeUndefined()
  expect(orbTier(55, 36)).toBeUndefined()
})

test("skips monochrome and terminals without Braille support", () => {
  expect(supportsBraille("linux", { TERM: "xterm-256color" })).toBe(true)
  expect(supportsBraille("linux", { TERM: "xterm-256color", NO_COLOR: "1" })).toBe(false)
  expect(supportsBraille("linux", { TERM: "dumb" })).toBe(false)
  expect(supportsBraille("linux", { LANG: "C" })).toBe(false)
  expect(supportsBraille("win32", {})).toBe(false)
  expect(supportsBraille("win32", { WT_SESSION: "present" })).toBe(true)
})

function luminance(color: RGBA) {
  const [r, g, b] = [color.r, color.g, color.b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: RGBA, b: RGBA) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x! + 0.05) / (y! + 0.05)
}

test("matches the mock's tones by contrast against the theme ground", () => {
  const accent = RGBA.fromHex("#7c5cff")
  const dark = [RGBA.fromHex("#121212"), RGBA.fromHex("#f5f5f7")] as const
  const light = [RGBA.fromHex("#ffffff"), RGBA.fromHex("#1d1d1f")] as const
  const tints = [
    [0.17, 0.24],
    [0.25, 0.34],
    [0.29, 0.42],
  ]
  for (const [ground, ink, mock] of [
    ["#121212", "#f5f5f7", dark],
    ["#000000", "#ededed", dark],
    ["#0f172a", "#cbd5e1", dark],
    ["#ffffff", "#1d1d1f", light],
    ["#f9f8f6", "#3a3a3c", light],
  ] as const) {
    const g = RGBA.fromHex(ground)
    const palette = orbPalette(g, RGBA.fromHex(ink), accent)
    tints.forEach(([rest, peak], layer) => {
      for (const [level, fraction] of [
        [0, rest!],
        [39, rest! + (peak! - rest!) * 0.39],
      ] as const) {
        const want = contrast(tint(mock[0], mock[1], fraction), mock[0])
        expect(contrast(palette[layer]![level]!, g)).toBeCloseTo(want, 1)
      }
    })
  }
})

function crowdedArt(frame: string) {
  const rows = frame.split("\n").map((line) => Array.from(line))
  // Words, chips and the wordmark get a clear ring; the panel's border line does not, so the orb shows inside it.
  const ink = (y: number, x: number) => {
    const char = rows[y]?.[x]
    return char !== undefined && char !== " " && !braille.test(char) && !/[\u2500-\u257f]/.test(char)
  }
  const crowded: string[] = []
  rows.forEach((row, y) =>
    row.forEach((char, x) => {
      if (!braille.test(char)) return
      // Words on one row with gaps of up to three spaces are one run, like the hint line.
      const left = [1, 2, 3].some((d) => ink(y, x - d))
      const right = [1, 2, 3].some((d) => ink(y, x + d))
      if (left && right) crowded.push(`${x},${y} inside a text run`)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (ink(y + dy, x + dx)) crowded.push(`${x},${y} next to ${rows[y + dy]![x + dx]}`)
    }),
  )
  return crowded
}

for (const [width, height] of [
  [120, 36],
  [80, 24],
] as const) {
  test(`keeps one clear cell around text and shows the orb inside the composer at ${width}x${height}`, async () => {
    using _terminal = simulateBrailleTerminal()
    await using setup = await createAppFixture({ width, height, config: { animations: false } })
    const screen = await setup.waitForFrame((frame) => braille.test(frame) && frame.includes("/ commands"))
    expect(crowdedArt(screen)).toEqual([])
    // The orb shows inside the see-through composer, on the rows that hold its text.
    const lines = screen.split("\n")
    const top = lines.findIndex((line) => line.includes("┌"))
    const bottom = lines.findIndex((line) => line.includes("└"))
    const inside = lines.slice(top + 1, bottom).map((line) => line.slice(line.indexOf("│") + 1, line.lastIndexOf("│")))
    expect(inside.filter((line) => braille.test(line)).length).toBe(inside.length)
    await setup.mockInput.typeText("Welcome composer text")
    const typed = await setup.waitForFrame((frame) => frame.includes("Welcome composer text"))
    expect(braille.test(typed)).toBe(true)
    expect(crowdedArt(typed)).toEqual([])
  })
}

test("reduced motion keeps the orb still and leaves the prompt above it", async () => {
  using _terminal = simulateBrailleTerminal()
  await using setup = await createAppFixture({ width: 80, height: 24, config: { animations: false } })
  await setup.waitForFrame((screen) => braille.test(screen) && screen.includes("commands"))
  const art = setup.renderer.root.findDescendantById(artID)
  expect(art).toBeDefined()
  expect(art?.animationFps).toBeUndefined()
  const artwork = (frame: string) =>
    frame
      .split("\n")
      .slice(0, 4)
      .map((line) => line.replace(/[^\u2801-\u28ff]/g, ""))
  const still = artwork(setup.captureCharFrame())
  const dots = setup
    .captureSpans()
    .lines.flatMap((line) => line.spans)
    .filter((span) => braille.test(span.text))
  const colors = new Set(dots.map((span) => span.fg.toInts().join()))
  expect(colors.size).toBeGreaterThanOrEqual(3)
  await Bun.sleep(200)
  expect(artwork(setup.captureCharFrame())).toEqual(still)
  await setup.mockInput.typeText("Welcome composer text")
  await setup.waitForFrame((screen) => screen.includes("Welcome composer text") && braille.test(screen))
  expect(setup.captureCharFrame()).toContain("█▄▀▀")
  expect(setup.captureCharFrame()).toContain("/ commands")
})

test.each([24, 25])("nothing jumps when the folder's branch comes in, at %s rows", async (height) => {
  using _terminal = simulateBrailleTerminal()
  const known = Promise.withResolvers<void>()
  await using setup = await createAppFixture({
    width: 80,
    height,
    config: { animations: false },
    async fetch(url) {
      if (url.pathname === "/api/location" || url.pathname === "/api/vcs") await known.promise
      return undefined
    },
  })
  const rows = (screen: string) => {
    const lines = screen.split("\n")
    return [lines.findIndex((line) => line.includes("█▄▀▀")), lines.findIndex((line) => line.includes("┌"))]
  }
  const before = await setup.waitForFrame((screen) => screen.includes("█▄▀▀") && screen.includes("/ commands"))
  expect(before).not.toContain("· main")
  known.resolve()
  const after = await setup.waitForFrame((screen) => screen.split("· main").length > 3)
  expect(rows(after)).toEqual(rows(before))
})

test("destroys the animated layer when opening an existing session", async () => {
  const session = {
    id: "ses_orb_fixture",
    title: "Orb test session",
    projectID: "proj_test",
    location: { directory },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  using _terminal = simulateBrailleTerminal()
  await using setup = await createAppFixture({
    width: 120,
    height: 36,
    config: { animations: true, tabs: { mode: "off" }, keybinds: { "session.list": "f6" } },
    fetch(url) {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === "/api/session/ses_orb_fixture") return json({ data: session })
      if (url.pathname === "/api/session/ses_orb_fixture/message") return json({ data: [], cursor: {} })
      if (/^\/api\/session\/ses_orb_fixture\/(inbox|permission)$/.test(url.pathname)) return json({ data: [] })
    },
  })
  await setup.waitForFrame((screen) => braille.test(screen))
  const art = setup.renderer.root.findDescendantById(artID)
  expect(art?.animationFps).toBe(12)
  setup.mockInput.pressKey("F6")
  await setup.waitForFrame((screen) => screen.includes(session.title))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((screen) => art?.isDestroyed === true && !braille.test(screen))
  expect(setup.renderer.root.findDescendantById(artID)).toBeUndefined()
  expect(setup.captureCharFrame()).not.toMatch(braille)
})

test("the disabled watermark leaves the original composer", async () => {
  using _terminal = simulateBrailleTerminal()
  await using setup = await createAppFixture({ width: 120, height: 36, config: { orb_watermark: false } })
  const screen = await setup.waitForFrame((frame) => frame.includes("/ commands"))
  expect(screen).not.toMatch(braille)
  expect(screen).not.toContain("┌")
  expect(setup.renderer.root.findDescendantById(artID)).toBeUndefined()
})
