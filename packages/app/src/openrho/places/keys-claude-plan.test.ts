import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { dict } from "@/runtime/i18n/en"

// Keys offers nothing a person cannot use: Anthropic has not allowed a Claude plan in another maker's app. The lock
// itself stays where the engine has it.
test("the Keys page has no Claude plan row while Anthropic has not allowed it", () => {
  expect(fs.readFileSync(path.join(import.meta.dir, "keys.tsx"), "utf8")).not.toContain("openrho.keys.claude.plan")
  expect(Object.keys(dict).filter((key) => key.startsWith("openrho.keys.claude.plan"))).toEqual([])
})
