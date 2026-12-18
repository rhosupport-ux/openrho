import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { popularProviders } from "./order"

// OpenRho is a hard fork: OpenCode's own service (Zen and Go) is not a provider here, and RHOBEAR takes its first slot.
describe("provider order", () => {
  test("RHOBEAR leads the popular providers and no OpenCode provider is listed", () => {
    expect(popularProviders[0]).toBe("rhobear")
    expect(popularProviders.filter((id) => id.startsWith("opencode"))).toEqual([])
  })

  test("the unpaid-models featured list leads with RHOBEAR, not OpenCode", () => {
    const source = fs.readFileSync(path.join(import.meta.dir, "../models/unpaid.tsx"), "utf8")
    const featured = source.match(/const featuredProviders = \[([^\]]*)\]/)?.[1] ?? ""
    expect(featured.split(",")[0]?.trim()).toBe('"rhobear"')
    expect(featured).not.toContain("opencode")
  })
})
