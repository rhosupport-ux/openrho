import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { providerMarks } from "@/providers/provider-icon"
import { letterApp, markOf } from "./logo"

// The rule of 25 Dec 2026, the same in the app and on rhobear.ai: the owner's mark only where its rules allow it.
test("an app or maker whose owner allows it shows its own mark", () => {
  for (const name of ["Google Drive", "GitHub", "Canva", "Linear", "Telegram", "Zapier", "DeepSeek", "Gemma"])
    expect(markOf(name)).toBeDefined()
})

test("everybody else gets a letter", () => {
  const lettered = [
    "Gmail",
    "Google Calendar",
    "Slack",
    "Notion",
    "Sentry",
    "Google",
    "Mistral AI",
    "Mistral",
    "Moonshot AI",
  ]

  for (const name of [...lettered, "NVIDIA", "Alibaba", "Alibaba Qwen", "Qwen", "Z.ai", "Black Forest Labs", "Meta"])
    expect(markOf(name)).toBeUndefined()

  for (const id of ["google", "mistral", "moonshotai", "nvidia", "qwen", "zai"])
    expect(providerMarks.has(id)).toBe(false)
})

test("a lettered app's letter wears that app's colour, under its short name", () => {
  expect(letterApp("Gmail")).toEqual({ letter: "G", app: "gmail" })
  expect(letterApp("Google Calendar")).toEqual({ letter: "C", app: "calendar" })
  expect(letterApp("Slack")).toEqual({ letter: "S", app: "slack" })
  expect(letterApp("Notion")).toEqual({ letter: "N", app: "notion" })
  expect(letterApp("Sentry")).toEqual({ letter: "S", app: "sentry" })
  expect(letterApp("Context7")).toEqual({ letter: "C", app: undefined })
})

test("no mark file stays that nothing may show", () => {
  const files = readdirSync(join(import.meta.dir, "brand")).filter((file) => !file.endsWith(".md"))

  expect(files.filter((file) => /m-(google|mistral|moonshot|nvidia|qwen|zai|bfl)\./.test(file))).toEqual([])
})
