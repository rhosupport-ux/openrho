/**
 * Turns found keys into parts of the message: words stay words, a key becomes a chip that shows its name. The value
 * travels only in `CoverPiece`, so a covered prompt, its draft, its history entry and the text sent to the model hold
 * the name and never the value.
 */

import { isAttachment, mergeAdjacentText, withOffsets } from "@/composer/prompt-parts"
import type { ContentPart, Prompt } from "@/composer/state"
import { EnvSecret } from "@openrho/schema/env-secret"
import { findSecrets } from "./find"

export type CoverPiece =
  | { readonly type: "text"; readonly content: string }
  | { readonly type: "secret"; readonly name: string; readonly value: string }

/** Splits `text` into the words to keep and the keys to cover. A value in `plain` stays text. */
export function planCover(text: string, plain?: ReadonlySet<string>): CoverPiece[] {
  const pieces: CoverPiece[] = []
  let at = 0

  for (const hit of findSecrets(text)) {
    if (plain?.has(hit.value)) continue

    if (hit.start > at) pieces.push({ type: "text", content: text.slice(at, hit.start) })
    pieces.push({ type: "secret", name: EnvSecret.pasted(hit.name), value: hit.value })
    at = hit.end
  }

  if (at < text.length) pieces.push({ type: "text", content: text.slice(at) })

  return pieces
}

/** The same for a whole prompt. The name of a file, a chat or a skill stays what it is, also one that looks like a key. */
export const planTyped = (prompt: Prompt, plain?: ReadonlySet<string>): CoverPiece[] =>
  inline(prompt).flatMap((item): CoverPiece[] =>
    item.type === "text" ? planCover(item.content, plain) : [{ type: "text", content: item.content }],
  )

const part = (piece: CoverPiece): ContentPart =>
  piece.type === "text"
    ? { type: "text", content: piece.content, start: 0, end: 0 }
    : { type: "secret", name: piece.name, content: piece.name, start: 0, end: 0 }

const words = (content: string): ContentPart[] => (content ? [{ type: "text", content, start: 0, end: 0 }] : [])

const inline = (prompt: Prompt) => prompt.flatMap((item) => (isAttachment(item) ? [] : [item]))

const build = (parts: readonly ContentPart[], prompt: Prompt) =>
  withOffsets(mergeAdjacentText([...parts, ...prompt.filter(isAttachment)]))

/** The inline text of a prompt, the way the composer reads it into the editor. */
export const promptText = (prompt: Prompt) =>
  inline(prompt)
    .map((item) => item.content)
    .join("")

/** Puts `pieces` in at `at`, behind a mention the place falls into, and keeps everything else. */
export function insertCover(prompt: Prompt, at: number, pieces: readonly CoverPiece[]) {
  const before: ContentPart[] = []
  const after: ContentPart[] = []
  let position = 0

  for (const item of inline(prompt)) {
    const start = position
    position += item.content.length

    if (item.type === "text") {
      before.push(...words(item.content.slice(0, Math.max(0, at - start))))
      after.push(...words(item.content.slice(Math.max(0, at - start))))
      continue
    }

    const side = start < at ? before : after
    side.push(item)
  }

  const inserted = pieces.map(part)
  const cursor = promptText([...before, ...inserted]).length

  return { prompt: build([...before, ...inserted, ...after], prompt), cursor }
}

/** Where the place `at` of the text `was` stands in the text `now`, after somebody wrote before or behind it. */
export function followed(was: string, now: string, at: number) {
  let head = 0

  while (head < Math.min(was.length, now.length) && was[head] === now[head]) head++

  if (head >= at) return at
  let tail = 0

  while (tail < Math.min(was.length, now.length) - head && was[was.length - 1 - tail] === now[now.length - 1 - tail])
    tail++

  // Where the text around the place itself was written over, it stands behind what is new.
  return now.length - Math.min(tail, was.length - at)
}

/**
 * Covers the keys that stand in the text of `prompt` as `pieces` says, which came from this very text. A mention
 * keeps its place; a key never reaches into one, and what overlaps a mention stays as it is.
 */
export function coverPrompt(prompt: Prompt, pieces: readonly CoverPiece[]) {
  const next: ContentPart[] = []
  let position = 0

  let length = 0

  const keys = pieces.map((piece) => {
    const start = length
    length += (piece.type === "text" ? piece.content : piece.value).length

    return { start, end: length, piece }
  })

  for (const item of inline(prompt)) {
    const from = position
    const to = from + item.content.length
    position = to

    if (item.type !== "text") {
      next.push(item)
      continue
    }

    for (const key of keys) {
      const start = Math.max(from, key.start)
      const end = Math.min(to, key.end)

      if (start >= end) continue

      // A key that a mention cuts in two is shown once, by its first half; the other half goes with it.
      if (key.piece.type === "secret") {
        if (key.start >= from) next.push(part(key.piece))
        continue
      }

      next.push(...words(item.content.slice(start - from, end - from)))
    }
  }

  return { prompt: build(next, prompt), cursor: promptText(next).length }
}

/** Gives chips the names the store chose, all at once, and moves the caret with them. */
export function renameSecrets(prompt: Prompt, renamed: ReadonlyMap<string, string>, cursor: number) {
  let position = 0
  let caret = cursor

  const next = prompt.map((item): ContentPart => {
    if (isAttachment(item)) return item
    position += item.content.length
    const name = item.type === "secret" ? renamed.get(item.name) : undefined

    if (item.type !== "secret" || name === undefined) return item

    if (position <= cursor) caret += name.length - item.content.length

    return { ...item, name, content: name }
  })

  return { prompt: withOffsets(next), cursor: caret }
}

/** Puts the value back as text wherever its chip stands, for "Send it as text". */
export function uncover(prompt: Prompt, name: string, value: string) {
  const parts = inline(prompt)
  const last = parts.findLastIndex((item) => item.type === "secret" && item.name === name)
  const back = (item: ContentPart) => (item.type === "secret" && item.name === name ? words(value) : [item])

  return {
    prompt: build(parts.flatMap(back), prompt),
    cursor: promptText(parts.slice(0, last + 1).flatMap(back)).length,
  }
}
