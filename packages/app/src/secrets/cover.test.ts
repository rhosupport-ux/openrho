import { describe, expect, test } from "bun:test"
import type { Prompt } from "@/composer/state"
import { coverPrompt, insertCover, planCover, promptText, renameSecrets, uncover } from "./cover"

// Built at run time from pieces, so no line of this file reads like a key.
const key = ["s", "k", "-", "proj", "-", "Zx9".repeat(20)].join("")

const other = ["gh", "p_", "Ab3".repeat(12)].join("")

const text = (content: string): Prompt[number] => ({ type: "text", content, start: 0, end: 0 })

const chip = (name: string): Prompt[number] => ({ type: "secret", name, content: name, start: 0, end: 0 })

const file = (path: string): Prompt[number] => ({ type: "file", path, content: `@${path}`, start: 0, end: 0 })

const picture: Prompt[number] = { type: "path", id: "p1", path: "/tmp/a.png", filename: "a.png", mime: "image/png" }

const kinds = (prompt: Prompt) => prompt.map((part) => ("content" in part ? `${part.type}:${part.content}` : part.type))

describe("planning", () => {
  test("keeps the words and names each key", () => {
    expect(planCover(`use ${key} and ${other}.`)).toEqual([
      { type: "text", content: "use " },
      { type: "secret", name: "PASTED_OPENAI_API_KEY", value: key },
      { type: "text", content: " and " },
      { type: "secret", name: "PASTED_GITHUB_TOKEN", value: other },
      { type: "text", content: "." },
    ])
  })

  test("leaves what the person called no key", () => {
    expect(planCover(`use ${key}`, new Set([key]))).toEqual([{ type: "text", content: `use ${key}` }])
  })
})

describe("putting names into a message", () => {
  const pieces = [{ type: "secret", name: "PASTED_OPENAI_API_KEY", value: key }] as const

  test("at the caret, with everything around it kept", () => {
    const next = insertCover([text("use  now"), picture], 4, pieces)

    expect(kinds(next.prompt)).toEqual(["text:use ", "secret:PASTED_OPENAI_API_KEY", "text: now", "path"])
    expect(next.cursor).toBe("use PASTED_OPENAI_API_KEY".length)
    expect(JSON.stringify(next.prompt)).not.toContain(key)
  })

  test("beside a mention, in an empty box, and at the very start", () => {
    expect(kinds(insertCover([file("a.ts"), text(" x")], 5, pieces).prompt)).toEqual([
      "file:@a.ts",
      "secret:PASTED_OPENAI_API_KEY",
      "text: x",
    ])
    expect(kinds(insertCover([text("")], 0, pieces).prompt)).toEqual(["secret:PASTED_OPENAI_API_KEY"])
    expect(kinds(insertCover([text("x")], 0, pieces).prompt)).toEqual(["secret:PASTED_OPENAI_API_KEY", "text:x"])
  })

  test("over a typed key, and a mention keeps its place", () => {
    const prompt = [text("read "), file("a.ts"), text(` with ${key} please`), picture]
    const next = coverPrompt(prompt, planCover(promptText(prompt)))

    expect(kinds(next.prompt)).toEqual([
      "text:read ",
      "file:@a.ts",
      "text: with ",
      "secret:PASTED_OPENAI_API_KEY",
      "text: please",
      "path",
    ])
    expect(JSON.stringify(next.prompt)).not.toContain(key)
    expect(next.prompt.flatMap((part) => ("start" in part ? [[part.start, part.end]] : []))[3]).toEqual([16, 37])
  })
})

describe("names that change", () => {
  test("two at once, and the caret moves along", () => {
    const next = renameSecrets(
      [chip("A"), text(" "), chip("B")],
      new Map([
        ["A", "B"],
        ["B", "LONGER"],
      ]),
      3,
    )

    expect(kinds(next.prompt)).toEqual(["secret:B", "text: ", "secret:LONGER"])
    expect(next.cursor).toBe(8)
  })

  test("the key comes back wherever its name stood", () => {
    const next = uncover([text("a "), chip("K"), text(" b "), chip("K")], "K", "value")

    expect(kinds(next.prompt)).toEqual(["text:a value b value"])
    expect(next.cursor).toBe("a value b value".length)
  })
})
