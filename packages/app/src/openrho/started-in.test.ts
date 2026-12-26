import { expect, test } from "bun:test"
import type { JsonValue } from "@openrho/client/promise"
import { startedInProgram } from "./started-in"

const color = { light: "#157a4a", dark: "#5fd39a" }

const mark = { viewBox: "-2 -2 68 68", path: "M17.15 61.12L16.9-3.5e1,4Z" }

const read = (value: JsonValue) => startedInProgram({ "openrho/startedIn": value })

test("a program brings its own name, color and mark", () => {
  expect(read({ id: "gorho", name: "GoRho", color, mark })).toEqual({ name: "GoRho", color, mark })
})

test("the name stands alone when color or mark is missing or makes no sense", () => {
  const alone = { name: "GoRho", color: undefined, mark: undefined }

  expect(read({ name: "GoRho" })).toEqual(alone)
  expect(read({ name: "GoRho", color: "green", mark: { viewBox: "0 0 1 1" } })).toEqual(alone)
  expect(
    read({ name: "GoRho", color: { light: "url(x)", dark: "#fff" }, mark: { ...mark, path: 'M0 0"/><a' } }),
  ).toEqual(alone)
  expect(read({ name: "GoRho", mark: { ...mark, path: "M0 0" + "L1 1".repeat(5000) } })).toEqual(alone)
})

test("no name, or one a terminal would obey, is no sign", () => {
  expect(startedInProgram(undefined)).toBeUndefined()
  expect(startedInProgram({ startedIn: "Codex" })).toBeUndefined()
  expect(read("GoRho")).toBeUndefined()
  expect(read({ name: "   " })).toBeUndefined()
  expect(read({ name: "Go\u001b[31mRho" })).toBeUndefined()
  expect(read({ name: "G".repeat(41) })).toBeUndefined()
})
