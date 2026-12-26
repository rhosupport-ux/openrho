import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// RHOBEAR is a product line and brand made by Sun Sponge, LLC, never a trade name. The About
// page's copyright says so in every language; the pattern is written so it does not match itself.
const TRADE_NAME = /\bd[/.]b[/.]a\b|doing\s+business\s+as|\bdba\b/i

const dir = import.meta.dir

const locales = readdirSync(dir).filter((f) => /^[a-z]{2,3}(-[a-z]+)?\.ts$/.test(f))

describe("the company line", () => {
  test("finds the locale dictionaries", () => {
    expect(locales.length).toBeGreaterThan(50)
  })

  test("no dictionary calls RHOBEAR a trade name", () => {
    expect(locales.filter((f) => TRADE_NAME.test(readFileSync(join(dir, f), "utf8")))).toEqual([])
  })

  test("every About copyright reads © RHOBEAR, a brand of Sun Sponge, LLC", () => {
    for (const f of locales) {
      const line = readFileSync(join(dir, f), "utf8").match(/"settings\.about\.copyright": "([^"]*)"/)?.[1]

      if (line !== undefined) expect(`${f}: ${line}`).toBe(`${f}: © RHOBEAR, a brand of Sun Sponge, LLC`)
    }
  })
})
