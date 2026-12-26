import { expect, test } from "bun:test"
import { effectiveGroupBy, groupBysFor } from "./model"

test("grouping by computer is offered only with more than one, and reads as no grouping with one", () => {
  expect(groupBysFor(1)).not.toContain("server")
  expect(groupBysFor(2)).toContain("server")
  expect(effectiveGroupBy("server", 1)).toBe("none")
  expect(effectiveGroupBy("server", 2)).toBe("server")
  expect(effectiveGroupBy("none", 2)).toBe("none")
})
