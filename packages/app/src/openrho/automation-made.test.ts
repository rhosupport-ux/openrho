import { expect, test } from "bun:test"
import type { SessionMessageAssistantTool } from "@openrho/client/promise"
import { automationMade } from "./automation-made"

const call = (name: string, metadata: Record<string, unknown>) =>
  ({
    type: "tool",
    id: "call",
    name,
    state: { status: "completed", input: {}, content: [], metadata },
    time: { created: 1 },
  }) as unknown as SessionMessageAssistantTool

const automation = {
  id: "aut_mail",
  name: "Morning mail",
  trigger: { type: "cron", cron: "0 7 * * *", tz: "America/Phoenix" },
  tz: "America/Phoenix",
  status: "active",
  nextDueAt: "2026-12-24T07:00:00.000-07:00",
  action: { type: "prompt", prompt: "Read my mail", to: { subagent: "mail-reader", model: "rho/fast#low" } },
}

test("reads the automation a call made, called directly or in a script", () => {
  expect(automationMade(call("automation.create", { automation }))?.name).toBe("Morning mail")
  expect(automationMade(call("automation_create", { automation }))?.nextDueAt).toBe(automation.nextDueAt)
})

test("any other call stays a plain step", () => {
  expect(automationMade(call("automation.pause", { automation }))).toBeUndefined()
  expect(automationMade(call("automation.create", {}))).toBeUndefined()
  expect(automationMade(call("automation.create", { automation: { id: "aut_half" } }))).toBeUndefined()
})
