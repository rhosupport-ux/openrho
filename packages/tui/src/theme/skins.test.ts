import { expect, test } from "bun:test"
import { allThemes } from "./index"
import skins from "./assets/v2/skins.json"

const light = (hex: string) =>
  [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)

const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].toSorted((x, y) => x - y)

  return (high! + 0.05) / (low! + 0.05)
}

test("Clear colors keeps needs you apart from stopped and queued", () => {
  for (const mode of ["light", "dark"] as const) {
    const hue = skins.clear[mode]
    expect(hue.blue["400"], `${mode} stopped`).not.toBe(hue.gray["300"])
    expect(hue.blue["400"], `${mode} queued`).not.toBe(hue.orange["400"])
  }
})

test("the terminal has the app's skins, and every word in them reads, also on a changed line", () => {
  for (const [id, hues] of Object.entries(skins)) {
    expect(allThemes()[id], id).toBeDefined()
    for (const mode of ["light", "dark"] as const) {
      const hue = hues[mode]
      for (const ground of [hue.gray["900"], hue.gray["700"]]) {
        expect(contrast(hue.gray["100"], ground), `${id} ${mode}`).toBeGreaterThan(7)
        for (const name of ["purple", "blue", "green", "orange", "red"] as const)
          expect(contrast(hue[name]["400"], ground), `${id} ${mode} ${name}`).toBeGreaterThanOrEqual(4.5)
      }
      for (const name of ["green", "red"] as const)
        expect(contrast(hue[name]["400"], hue[name]["700"]), `${id} ${mode} ${name} line`).toBeGreaterThanOrEqual(4.5)
    }
  }
})
