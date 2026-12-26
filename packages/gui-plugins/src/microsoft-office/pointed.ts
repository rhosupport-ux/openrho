/** A part of a sheet, page or slide somebody points at, as the chip says it and as the model reads it. */
export type Pointing =
  | { kind: "cells"; path: string; sheet: string; from: string; to: string; text?: string }
  | { kind: "text"; path: string; text: string; paragraph?: number; page?: number }
  | { kind: "slide"; path: string; slide: number; text?: string }

export type Pointed = { label: string; subject: string }

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text)

// What stands in a file, and the file's name, is data: quoted as a string, so it can never end its quote and read as
// the person's words.
const quoted = (text: string) => JSON.stringify(cut(text, 500))

export function pointed(part: Pointing): Pointed {
  const path = quoted(part.path)

  if (part.kind === "cells") {
    const one = part.from === part.to
    const range = one ? part.from : `${part.from}:${part.to}`
    const where = `${one ? `cell ${part.from}` : `cells ${part.from} to ${part.to}`} of the sheet ${quoted(part.sheet)} in ${path}`
    const reads = part.text ? `, which ${one ? "reads" : "read"} ${quoted(part.text)}` : ""

    return { label: `${cut(part.sheet, 24)} ${range}`, subject: where + reads }
  }

  const short = part.text ? `“${cut(part.text.replace(/\s+/g, " ").trim(), 30)}”` : ""

  if (part.kind === "slide") {
    const slide = `Slide ${part.slide}`

    if (!part.text) return { label: slide, subject: `slide ${part.slide} of ${path}` }

    return { label: `${slide}: ${short}`, subject: `the text ${quoted(part.text)} on slide ${part.slide} of ${path}` }
  }

  const where = part.paragraph ? ` (paragraph ${part.paragraph})` : part.page ? ` (page ${part.page})` : ""

  return { label: short, subject: `the text ${quoted(part.text)}${where} in ${path}` }
}
