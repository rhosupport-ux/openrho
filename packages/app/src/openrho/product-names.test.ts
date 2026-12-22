import { describe, expect, test } from "bun:test"
import { product } from "./product-names"

// Rename wave 2 (12-20): tool ids keep the old product keys; people read the new names.
describe("product names on tool panels", () => {
  test("herald reads DeskRho and regent reads ReachRho", () => {
    expect(product("herald")).toBe("DeskRho")
    expect(product("regent")).toBe("ReachRho")
  })

  test("the other renamed products keep their names", () => {
    expect(product("forge")).toBe("ShapeRho")
    expect(product("computer")).toBe("DriveRho")
    expect(product("capturd")).toBe("DemoRho")
    expect(product("mcp")).toBe("MCP")
  })
})
