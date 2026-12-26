import { expect, test } from "bun:test"
import { automationName, readAnswer, understand } from "./sentence"

const now = new Date(2026, 11, 23, 14, 0)

const when = (sentence: string) => understand(sentence, now)?.trigger

test("reads when and what from one sentence", () => {
  expect(understand("Every weekday at 9, sum up my open pull requests", now)).toEqual({
    trigger: { type: "cron", cron: "0 9 * * 1-5" },
    task: "Sum up my open pull requests",
  })
  expect(understand("Check the shop still opens every hour.", now)).toEqual({
    trigger: { type: "cron", cron: "0 * * * *" },
    task: "Check the shop still opens.",
  })
  expect(understand("Please write a sales note every Friday at 5 pm and mail it", now)?.task).toBe(
    "Write a sales note and mail it",
  )
})

test("knows the usual ways to say a time", () => {
  expect(when("every day at 17:30 tidy up")).toEqual({ type: "cron", cron: "30 17 * * *" })
  expect(when("every evening at 6 tidy up")).toEqual({ type: "cron", cron: "0 18 * * *" })
  expect(when("every morning tidy up")).toEqual({ type: "cron", cron: "0 9 * * *" })
  expect(when("on weekends at noon tidy up")).toEqual({ type: "cron", cron: "0 12 * * 0,6" })
  expect(when("every 15 minutes look at the site")).toEqual({ type: "every", every: "15 minutes" })
  expect(when("in 10 minutes remind me")).toEqual({ type: "at", at: "in 10 minutes" })
  expect(when("tomorrow at 9 am call the bank")).toEqual({ type: "at", at: "2026-12-24T09:00" })
  expect(when("every month tidy up")).toEqual({ type: "cron", cron: "0 9 1 * *" })
})

test("leaves what it cannot read to a model", () => {
  expect(understand("Tidy the photo folder", now)).toBeUndefined()
  expect(understand("Every weekday at 9", now)).toBeUndefined()
  expect(understand("every day at 27 tidy up", now)).toBeUndefined()
})

test("takes a model's answer only when it is whole", () => {
  expect(readAnswer('```json\n{"trigger":{"type":"cron","cron":"0 9 * * 1"},"task":"Räum auf"}\n```')).toEqual({
    trigger: { type: "cron", cron: "0 9 * * 1" },
    task: "Räum auf",
  })
  expect(readAnswer('{"trigger": null}')).toBeUndefined()
  expect(readAnswer("I cannot do that")).toBeUndefined()
})

test("cuts a long name at a word", () => {
  expect(automationName("Sum up my open pull requests.")).toBe("Sum up my open pull requests")
  expect(automationName("word ".repeat(30)).length).toBeLessThan(62)
})
