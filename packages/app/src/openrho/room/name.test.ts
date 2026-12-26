import { expect, test } from "bun:test"
import { nameFor } from "./name"

const agents = [
  { value: "build", label: "Build" },
  { value: "plan", label: "Plan" },
  { value: "reviewer", label: "Reviewer" },
]
const pick = (name: string, from: string, to: string) =>
  nameFor({ name, from, to, agents, ours: ["Builder", "Checker"] })

test("a member's name follows the agent picked", () => {
  expect(pick("Checker", "plan", "reviewer")).toBe("Reviewer")
  expect(pick("Reviewer", "reviewer", "build")).toBe("Build")
  expect(pick("", "build", "plan")).toBe("Plan")
})

test("a name the person wrote stays", () => {
  expect(pick("Ada", "build", "plan")).toBe("Ada")
})
