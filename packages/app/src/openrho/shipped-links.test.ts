import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { API_URL, DOCS_URL } from "./model"

// OpenRho is a hard fork: documentation and account links open our own pages, never OpenCode's docs or Console.
const SURFACES = [
  "shell/commands/desktop-menu.ts",
  "settings/appearance/appearance.tsx",
  "settings/providers/extensions.tsx",
  "settings/workspaces/project-extensions.tsx",
  "providers/connect/dialog.tsx",
]

describe("shipped links", () => {
  test("docs and credit are our own pages", () => {
    expect(DOCS_URL).toBe("https://rhobear.ai/docs")
    expect(API_URL).toBe("https://api.rhobear.ai/buy/api")
  })

  for (const file of SURFACES) {
    test(`${file} links nothing on opencode.ai`, () => {
      const source = fs.readFileSync(path.join(import.meta.dir, "..", file), "utf8")
      expect(source).not.toContain("opencode.ai")
    })
  }
})
