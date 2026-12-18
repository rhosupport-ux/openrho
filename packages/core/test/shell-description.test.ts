import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Input } from "@opencode/core/tool/plugin/shell"

// rho names each command on its action row with the agent's own short description ("Run the tests").
test("a shell call may carry a short description of what it does", () => {
  expect(Schema.decodeUnknownSync(Input)({ command: "npm test", description: "Run the tests" })).toEqual({
    command: "npm test",
    description: "Run the tests",
  })
  expect(Schema.decodeUnknownSync(Input)({ command: "npm test" })).toEqual({ command: "npm test" })
})
