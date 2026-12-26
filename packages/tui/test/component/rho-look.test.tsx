/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { useRhoLook } from "../../src/component/rho-look"
import { ConfigProvider } from "../../src/config"
import { ThemeProvider } from "../../src/context/theme"
import skins from "../../src/theme/assets/v2/skins.json"
import { emptyThemeSource } from "../fixture/fixture"
import { TestTuiContexts } from "../fixture/tui-environment"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"

const states = ["done", "running", "needs-you", "failed", "queued", "denied", "stopped"] as const

type Seen = {
  fill: RGBA
  ground: RGBA
  card: RGBA
  on: RGBA
  state: Record<(typeof states)[number], ReturnType<ReturnType<typeof useRhoLook>["state"]>>
}

async function look(name: string, mode: "light" | "dark") {
  const seen: Seen[] = []

  function Probe() {
    const now = useRhoLook()
    seen.push({
      fill: now.fill,
      ground: now.ground,
      card: now.card,
      on: now.onAccent,
      state: {
        done: now.state("done"),
        running: now.state("running"),
        "needs-you": now.state("needs-you"),
        failed: now.state("failed"),
        queued: now.state("queued"),
        denied: now.state("denied"),
        stopped: now.state("stopped"),
      },
    })

    return <text>.</text>
  }

  const app = await testRender(() => (
    <TestTuiContexts>
      <ConfigProvider config={createTuiResolvedConfig({ theme: { name, mode } })}>
        <ThemeProvider mode={mode} source={emptyThemeSource}>
          <Probe />
        </ThemeProvider>
      </ConfigProvider>
    </TestTuiContexts>
  ))
  await app.renderOnce()
  app.renderer.destroy()

  return seen[0]!
}

const hex = (color: RGBA) => color.toString()

const line = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = (c: RGBA) => 0.2126 * line(c.r) + 0.7152 * line(c.g) + 0.0722 * line(c.b)
const contrast = (a: RGBA, b: RGBA) => {
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y)

  return (high! + 0.05) / (low! + 0.05)
}

test("a skin colours the person's message and the dots too, and the house theme keeps its own", async () => {
  const house = await look("rhobear", "dark")
  expect(hex(house.fill)).toBe(hex(RGBA.fromHex("#c6c8cd")))
  expect(hex((await look("rhobear", "light")).fill)).toBe(hex(RGBA.fromHex("#1d1d1f")))
  expect(contrast(house.on, house.fill)).toBeGreaterThan(7)
  expect(hex(house.state.running.dot)).toBe(hex(RGBA.fromHex("#f5f5f7")))
  expect(hex((await look("violet", "dark")).fill)).toBe(hex(RGBA.fromHex("#6d5bd0")))
  expect(hex(house.state.done.dot)).toBe(hex(RGBA.fromHex("#2fbf86")))

  for (const [name, hues] of Object.entries(skins))
    for (const mode of ["light", "dark"] as const) {
      const skin = await look(name, mode)
      expect(hex(skin.fill), `${name} ${mode}`).toBe(hex(RGBA.fromHex(hues[mode].purple["400"])))
      expect(hex(skin.state.done.dot), `${name} ${mode}`).toBe(hex(skin.state.done.fg))
      expect(hex(skin.on), `${name} ${mode}`).toBe(hex(RGBA.fromHex(mode === "light" ? "#ffffff" : "#000000")))
    }
})

// The house dot was the only visible state cue on these themes' light grounds: the state word is the theme's own
// feedback colour, which several light themes set for a dark ground. Copying the word into the dot takes the cue away.
test("a state dot is not made invisible by a light theme", async () => {
  const bad: string[] = []

  for (const name of ["dracula", "monokai", "vesper", "openrho"])
    for (const mode of ["light", "dark"] as const) {
      const theme = await look(name, mode)
      for (const state of states) {
        const ratio = contrast(theme.state[state].dot, theme.card)
        if (ratio < 1.5)
          bad.push(
            `${name} ${mode} ${state}: dot ${theme.state[state].dot.toString()} on card ${theme.card.toString()} = ${ratio.toFixed(2)}:1`,
          )
      }
    }

  expect(bad).toEqual([])
})

// The person's message and the selected action or agent are drawn in look.fill; if that is the page's or the card's
// own colour, the bubble and the selection have no visible edge.
test("the person's message and the selected action stand out from the page and the card", async () => {
  const bad: string[] = []

  for (const name of ["dracula", "monokai", "vesper", "openrho"])
    for (const mode of ["light", "dark"] as const) {
      const theme = await look(name, mode)
      for (const [where, background] of [
        ["ground", theme.ground],
        ["card", theme.card],
      ] as const) {
        const ratio = contrast(theme.fill, background)
        if (ratio < 1.5)
          bad.push(
            `${name} ${mode}: fill ${theme.fill.toString()} on ${where} ${background.toString()} = ${ratio.toFixed(2)}:1`,
          )
      }
    }

  expect(bad).toEqual([])
})

// The dot is the state word's colour where that colour reads on the card; only where it does not does the house dot replace it.
test("a state dot keeps the word's colour where that colour reads", async () => {
  const github = await look("github", "light")

  expect(contrast(github.state.done.fg, github.card)).toBeGreaterThanOrEqual(2)
  expect(hex(github.state.done.dot)).toBe(hex(github.state.done.fg))
})

// The person's own message is drawn in look.fill; its text and links are drawn in look.onAccent. A skin whose fill is
// its accent once painted the URL in the bubble's own colour.
test("the person's message and its links read on the bubble", async () => {
  const bad: string[] = []

  for (const name of ["rhobear", ...Object.keys(skins)])
    for (const mode of ["light", "dark"] as const) {
      const theme = await look(name, mode)
      const ratio = contrast(theme.on, theme.fill)
      if (ratio < 4.5)
        bad.push(
          `${name} ${mode}: text ${theme.on.toString()} on fill ${theme.fill.toString()} = ${ratio.toFixed(2)}:1`,
        )
    }

  expect(bad).toEqual([])
})

test("Clear colors keeps needs you apart from stopped and queued in the terminal", async () => {
  const bad: string[] = []

  for (const mode of ["light", "dark"] as const) {
    const theme = await look("clear", mode)
    for (const other of ["stopped", "queued"] as const) {
      if (hex(theme.state["needs-you"].fg) === hex(theme.state[other].fg))
        bad.push(`${mode}: needs-you word and ${other} word are both ${theme.state["needs-you"].fg.toString()}`)
      if (hex(theme.state["needs-you"].dot) === hex(theme.state[other].dot))
        bad.push(`${mode}: needs-you dot and ${other} dot are both ${theme.state["needs-you"].dot.toString()}`)
    }
  }

  expect(bad).toEqual([])
})
