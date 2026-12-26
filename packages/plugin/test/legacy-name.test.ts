import { expect, test } from "bun:test"
import { currentSpecifier, earlierSpecifier } from "../src/legacy-name"

test("a plugin written for the earlier name gets ours, only after the rename", () => {
  expect(currentSpecifier("@opencode/plugin/tui", "@openrho/")).toBe("@openrho/plugin/tui")
  expect(currentSpecifier("@opencode/plugin/tui", "@opencode/")).toBe("@opencode/plugin/tui")
  expect(currentSpecifier("solid-js", "@openrho/")).toBe("solid-js")
  expect(earlierSpecifier("@openrho/client", "@openrho/")).toBe("@opencode/client")
  expect(earlierSpecifier("@opencode/client", "@opencode/")).toBeUndefined()
  expect(earlierSpecifier("effect", "@openrho/")).toBeUndefined()
})
