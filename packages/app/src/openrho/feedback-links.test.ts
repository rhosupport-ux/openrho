import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { SUPPORT_URL } from "./model"

// OpenRho is a hard fork: "Send feedback" goes to our support, never to OpenCode's feedback form.
const SURFACES = [
  "home/projects/controller.tsx",
  "settings/general/general.tsx",
  "shell/errors/error.tsx",
  "shell/titlebar/titlebar.tsx",
]

describe("feedback links", () => {
  test("support is our own page", () => {
    expect(SUPPORT_URL).toBe("https://rhobear.ai/support")
  })

  for (const file of SURFACES) {
    test(`${file} opens our support, not OpenCode's feedback form`, () => {
      const source = fs.readFileSync(path.join(import.meta.dir, "..", file), "utf8")
      expect(source).not.toContain("opencode.ai/desktop-feedback")
      expect(source).toContain("SUPPORT_URL")
    })
  }
})
