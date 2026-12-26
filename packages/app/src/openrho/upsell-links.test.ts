import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { API_URL } from "./model"

// OpenRho is a hard fork: the "free limit reached" upsell sells our own prepaid credit, never OpenCode's Go plan.
const SURFACES = ["session/usage-exceeded-dialogs.tsx", "session/composer/free-limit-panel.tsx"]

describe("upsell links", () => {
  test("credit is bought on our own page", () => {
    expect(API_URL).toBe("https://api.rhobear.ai/buy/api")
  })

  for (const file of SURFACES) {
    test(`${file} sends people to our credit page, not OpenCode's Go plan`, () => {
      const source = fs.readFileSync(path.join(import.meta.dir, "..", file), "utf8")
      expect(source).not.toContain("opencode.ai")
      expect(source).toContain("API_URL")
    })
  }

  test("the English upsell copy no longer sells OpenCode Go", () => {
    const ui = fs.readFileSync(path.join(import.meta.dir, "../../../ui/src/i18n/en.ts"), "utf8")
    const app = fs.readFileSync(path.join(import.meta.dir, "../runtime/i18n/en.ts"), "utf8")
    expect(ui).not.toContain("Subscribe to OpenCode Go")
    expect(app).not.toContain("subscribe to Go")
    expect(app).not.toContain("Subscribe to Go")
  })

  test("the upsell never opens an OpenCode provider connection", () => {
    for (const file of SURFACES) {
      const source = fs.readFileSync(path.join(import.meta.dir, "..", file), "utf8")
      expect(source).not.toMatch(/(connect|select)\("opencode"\)/)
    }
  })

  test("no locale carries a translated Go subscription offer: they fall back to the English credit copy", () => {
    const dirs = [path.join(import.meta.dir, "../runtime/i18n"), path.join(import.meta.dir, "../../../ui/src/i18n")]
    const keys = [
      "session.freeLimit.reset",
      "session.freeLimit.noReset",
      "session.freeLimit.subscribe",
      "dialog.usageExceeded.freeTier.description",
      "dialog.usageExceeded.freeTier.actionLabel",
    ]

    for (const dir of dirs)
      for (const name of fs
        .readdirSync(dir)
        .filter((file) => /^[a-z]{2,3}(-[A-Za-z]+)?\.ts$/.test(file) && file !== "en.ts"))
        for (const key of keys) expect(fs.readFileSync(path.join(dir, name), "utf8")).not.toContain(`"${key}"`)
  })
})
