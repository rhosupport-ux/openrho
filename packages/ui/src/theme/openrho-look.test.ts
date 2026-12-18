import { expect, test } from "bun:test"
import { DEFAULT_THEME_ID } from "./machine"
import theme from "./themes/openrho.json"
import { readFileSync } from "node:fs"

const source = readFileSync(new URL("./rhobear-design/tokens.css", import.meta.url), "utf8")
function role(block: string, key: string) {
  return block.match(new RegExp("--rb-" + key + ":\\s*([^;]+);"))?.[1]?.trim()
}
test("OpenRho opens with the pinned light and night palette", () => {
  expect(DEFAULT_THEME_ID).toBe(theme.id)
  const light = source.split(':root, [data-theme="light"] {')[1]!.split("}")[0]!
  const dark = source.split('[data-theme="night"] {')[1]!.split("}")[0]!
  for (const [block, variant] of [[light, theme.light], [dark, theme.dark]] as const) {
    expect(variant.palette.neutral).toBe(role(block, "ground")!)
    expect(variant.palette.ink).toBe(role(block, "ink")!)
    expect(variant.palette.primary).toBe(role(block, "fill")!)
    expect(variant.palette.interactive).toBe(role(block, "accent")!)
    expect(variant.v2Overrides["v2-background-bg-deep"]).toBe(role(block, "ground")!)
  }
})
