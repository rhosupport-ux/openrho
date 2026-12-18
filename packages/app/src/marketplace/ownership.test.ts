import { expect, test } from "bun:test"
import { createOwnership } from "./ownership"

const scope = "server-a|/work"

test("a same-named server Marketplace did not add is never treated as its pinned package", () => {
  const own = createOwnership()
  // Someone else added a disabled server under the reserved name, with a different command.
  own.observe(scope, [{ name: "market-memory" }])
  expect(own.owns(scope, { name: "market-memory" })).toBe(false)
})

test("Marketplace owns what it added, while it stays present, in that server and folder only", () => {
  const own = createOwnership()
  own.claim(scope, "market-memory")
  own.observe(scope, [{ name: "market-memory" }])
  expect(own.owns(scope, { name: "market-memory" })).toBe(true)
  expect(own.owns("server-b|/work", { name: "market-memory" })).toBe(false)
  expect(own.owns("server-a|/other", { name: "market-memory" })).toBe(false)
})

test("once its entry is seen gone, a later entry under the same name is someone else's", () => {
  const own = createOwnership()
  own.claim(scope, "market-memory")
  own.observe(scope, [])
  own.observe(scope, [{ name: "market-memory" }])
  expect(own.owns(scope, { name: "market-memory" })).toBe(false)
})

test("release forgets the entry, and a plugin-provided entry is never owned", () => {
  const own = createOwnership()
  own.claim(scope, "market-memory")
  own.release(scope, "market-memory")
  expect(own.owns(scope, { name: "market-memory" })).toBe(false)
  own.claim(scope, "market-thinking")
  expect(own.owns(scope, { name: "market-thinking", integrationID: "plugin-x" })).toBe(false)
})

test("a hosted entry Marketplace added is owned only under the credential ID core derives for its own endpoint", () => {
  const own = createOwnership()
  own.claim(scope, "market-linear")
  const expected = "mcp_ddb119be761835ac"
  expect(own.owns(scope, { name: "market-linear", integrationID: expected }, expected)).toBe(true)
  // Another server under the reserved name, or a plugin's entry, carries a different ID.
  expect(own.owns(scope, { name: "market-linear", integrationID: "mcp_0000000000000000" }, expected)).toBe(false)
  expect(own.owns(scope, { name: "market-linear", integrationID: "plugin-x" }, expected)).toBe(false)
})
