import { expect, test } from "bun:test"
import { agentLabel } from "./agent-label"

test("capitalizes the agent when agents are visible", () => {
  expect(agentLabel("plan", true)).toBe("Plan")
})

test("calls the engine's own agent by the name a person knows", () => {
  expect(agentLabel("build", true)).toBe("Rho")
})

test("omits the agent when agents are hidden or missing", () => {
  expect(agentLabel("build", false)).toBe("")
  expect(agentLabel(undefined, true)).toBe("")
})
