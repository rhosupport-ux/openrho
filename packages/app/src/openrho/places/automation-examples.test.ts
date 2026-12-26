import { expect, test } from "bun:test"
import { understand } from "@/automations/sentence"
import { dict } from "@/runtime/i18n/en"
import { EXAMPLES, exampleName, exampleSentence } from "./automation-examples"

const now = new Date(2026, 11, 23, 14, 0)

test("every example is read without a model, at the hour it says", () => {
  expect(EXAMPLES.map((item) => [item.id, understand(dict[exampleSentence(item.id)], now)?.trigger])).toEqual([
    ["morning", { type: "cron", cron: "0 8 * * *" }],
    ["pulls", { type: "cron", cron: "0 9 * * 1-5" }],
    ["page", { type: "cron", cron: "0 * * * *" }],
    ["downloads", { type: "cron", cron: "0 17 * * 5" }],
    ["backup", { type: "cron", cron: "0 18 * * *" }],
    ["packages", { type: "cron", cron: "0 9 * * 1" }],
    ["week", { type: "cron", cron: "0 17 * * 5" }],
  ])
})

test("every example has a short name of its own, and a task left to do", () => {
  const names = EXAMPLES.map((item) => dict[exampleName(item.id)])
  expect(new Set(names).size).toBe(EXAMPLES.length)

  for (const item of EXAMPLES) expect(understand(dict[exampleSentence(item.id)], now)?.task.length).toBeGreaterThan(20)
})
