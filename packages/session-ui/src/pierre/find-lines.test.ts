import { describe, expect, test } from "bun:test"
import { parseDiffFromFile } from "@pierre/diffs"
import { diffLines, findInLines, textLines } from "./find-lines"

const text = (count: number, changed: number[] = []) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}${changed.includes(i + 1) ? " new" : ""}\n`).join("")

const places = (matches: ReturnType<typeof findInLines>) =>
  matches.map((match) => ("at" in match ? `${match.at.side}:${match.at.line}:${match.start}-${match.end}` : "range"))

describe("find in a long text", () => {
  test("finds words in lines far from the window, whatever their case", () => {
    expect(places(findInLines(textLines(text(20000)), "LINE 19999"))).toEqual(["additions:19999:0-10"])
    expect(findInLines(textLines(text(5000)), "line 1")).toHaveLength(1111)
  })

  test("finds two in one line and none that overlap", () => {
    expect(places(findInLines(textLines("aaaa\nb"), "aa"))).toEqual(["additions:1:0-2", "additions:1:2-4"])
  })
})

describe("find in a change", () => {
  const diff = parseDiffFromFile(
    { name: "a.txt", contents: text(300) },
    { name: "a.txt", contents: text(300, [20, 250]) },
  )

  test("reads both sides of a change, and an unchanged line once", () => {
    expect(places(findInLines(diffLines(diff, new Map()), "line 250"))).toEqual([
      "deletions:250:0-8",
      "additions:250:0-8",
    ])
    expect(places(findInLines(diffLines(diff, new Map()), "line 249"))).toEqual(["additions:249:0-8"])
  })

  test("leaves out what stands behind an unmodified row until it is opened", () => {
    expect(findInLines(diffLines(diff, new Map()), "line 100")).toEqual([])
    expect(places(findInLines(diffLines(diff, true), "line 100"))).toEqual(["additions:100:0-8"])
    expect(places(findInLines(diffLines(diff, new Map([[1, { fromStart: 100, fromEnd: 0 }]])), "line 100"))).toEqual([
      "additions:100:0-8",
    ])
    expect(places(findInLines(diffLines(diff, true), "line 300"))).toEqual(["additions:300:0-8"])
  })
})
