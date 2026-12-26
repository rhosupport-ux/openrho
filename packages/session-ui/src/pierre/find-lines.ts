import type { FileDiffMetadata, HunkExpansionRegion } from "@pierre/diffs"
import type { DiffSelectionSide } from "./diff-selection"

/** A line a view can show, whether or not its row is drawn now. */
export type FindLine = { readonly line: number; readonly side: DiffSelectionSide; readonly text: string }

/** Where a search found its words: in a line of the text, or, in a view that draws every row, in the page itself. */
export type FindMatch =
  | { readonly at: FindLine; readonly start: number; readonly end: number }
  | { readonly range: Range }

export function findInLines(lines: readonly FindLine[], query: string): FindMatch[] {
  const needle = query.toLowerCase()

  return lines.flatMap((at) => {
    const hay = at.text.toLowerCase()
    const matches: FindMatch[] = []

    for (let start = hay.indexOf(needle); start !== -1; start = hay.indexOf(needle, start + needle.length))
      matches.push({ at, start, end: start + needle.length })

    return matches
  })
}

export const lineKey = (at: { line: number; side: DiffSelectionSide }) => `${at.side}:${at.line}`

export const textLines = (contents: string): FindLine[] =>
  contents.split("\n").map((text, index) => ({ line: index + 1, side: "additions", text }))

/** The lines a change shows, top to bottom. Unchanged lines behind a "N unmodified lines" row are not among them. */
export function diffLines(
  diff: FileDiffMetadata,
  expanded: ReadonlyMap<number, HunkExpansionRegion> | true,
): FindLine[] {
  const lines: FindLine[] = []

  const add = (side: DiffSelectionSide, line: number, index: number) => {
    const text = (side === "additions" ? diff.additionLines : diff.deletionLines)[index]

    if (text !== undefined) lines.push({ line, side, text })
  }

  // The unchanged lines `from` to `to` that stand before hunk `index`, or after the last one.
  const gap = (index: number, from: number, to: number) => {
    if (diff.isPartial) return
    const region = expanded === true ? undefined : expanded.get(index)

    for (let line = from; line <= to; line++) {
      const drawn =
        expanded === true || to - from < 1 || (region && (line < from + region.fromStart || line > to - region.fromEnd))

      if (drawn) add("additions", line, line - 1)
    }
  }

  let next = 1

  diff.hunks.forEach((hunk, index) => {
    // A side with no lines names the line before it.
    const before = hunk.additionStart - (hunk.additionCount === 0 ? 0 : 1)
    gap(index, next, before)
    next = before + hunk.additionCount + 1

    const addition = (at: number) => hunk.additionStart + at - hunk.additionLineIndex
    const deletion = (at: number) => hunk.deletionStart + at - hunk.deletionLineIndex

    for (const part of hunk.hunkContent) {
      if (part.type === "context") {
        for (let i = 0; i < part.lines; i++)
          add("additions", addition(part.additionLineIndex + i), part.additionLineIndex + i)
        continue
      }

      for (let i = 0; i < part.deletions; i++)
        add("deletions", deletion(part.deletionLineIndex + i), part.deletionLineIndex + i)

      for (let i = 0; i < part.additions; i++)
        add("additions", addition(part.additionLineIndex + i), part.additionLineIndex + i)
    }
  })
  gap(diff.hunks.length, next, diff.additionLines.length)

  return lines
}
