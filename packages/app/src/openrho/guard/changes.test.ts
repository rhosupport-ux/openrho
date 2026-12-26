import { expect, test } from "bun:test"
import { changeLines } from "./changes"

const patch = (file: string, ...lines: string[]) =>
  [`Index: ${file}`, "===", `--- ${file}`, `+++ ${file}`, "@@ -1,3 +1,3 @@", ...lines, ""].join("\n")

test("an edit shows the lines that go and the lines that come, without the patch's own marks", () => {
  expect(
    changeLines({ files: [{ file: "knox.md", patch: patch("knox.md", " # Rules", "-Two rules", "+Three rules") }] }),
  ).toEqual([
    { kind: "removed", text: "Two rules" },
    { kind: "added", text: "Three rules" },
  ])
})

test("a change of several files names each; anything else shows nothing", () => {
  const files = [
    { file: "a.md", patch: patch("a.md", "+one") },
    { file: "b.md", patch: patch("b.md", "-two") },
  ]

  expect(changeLines({ files }).map((line) => line.text)).toEqual(["a.md", "one", "b.md", "two"])
  expect(changeLines({ command: "ls" })).toEqual([])
  expect(changeLines(undefined)).toEqual([])
})
