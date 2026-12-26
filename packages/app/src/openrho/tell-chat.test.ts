import { expect, test } from "bun:test"
import { Session } from "@openrho/schema/session"
import type { Prompt } from "@/composer/state"
import { addressed } from "./tell-chat"

const words = "Write to {{chat}}: "
const invoice = { id: "ses_invoice", title: "Fix the invoice total" }
const launch = { id: "ses_launch", title: "Launch post" }
const said = (prompt: Prompt) => prompt.map((part) => ("content" in part ? part.content : `[${part.type}]`)).join("")

test("an empty box gets the first words and the other chat's name", () => {
  const prompt = addressed([{ type: "text", content: "", start: 0, end: 0 }], invoice, words)
  expect(said(prompt)).toBe("Write to @Fix the invoice total: ")
  expect(prompt[1]).toMatchObject({ type: "session", id: Session.ID.make("ses_invoice"), start: 9, end: 31 })
})

test("words typed before become the message, and files stay with it", () => {
  const image = { type: "path", id: "p1", path: "/tmp/a.png", filename: "a.png", mime: "image/png" } as const
  const prompt = addressed([{ type: "text", content: "the total is 42", start: 0, end: 15 }, image], invoice, words)
  expect(said(prompt)).toBe("Write to @Fix the invoice total: the total is 42[path]")
})

test("a second choice takes the place of the first", () => {
  const first = addressed([{ type: "text", content: "it is 42", start: 0, end: 8 }], invoice, words)
  expect(said(addressed(first, launch, words))).toBe("Write to @Launch post: it is 42")
})

test("a box that begins with a mention keeps it", () => {
  const prompt = addressed(
    [{ type: "session", id: Session.ID.make("ses_launch"), content: "@Launch post", start: 0, end: 12 }],
    invoice,
    words,
  )
  expect(said(prompt)).toBe("Write to @Fix the invoice total: @Launch post")
})
