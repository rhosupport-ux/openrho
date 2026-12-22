import { expect, test } from "bun:test"
import { handoffPrompt, handoffModels, canStartHandoff } from "./handoff"

const job = { folder: "/work/site", branch: "fix/login", commit: "abc1234", summary: "  Finish login tests.  " }

test("handoff includes the approved summary and current repository, without resetting or resuming the old harness", () => {
  const prompt = handoffPrompt(job)
  expect(prompt).toContain("/work/site")
  expect(prompt).toContain("fix/login")
  expect(prompt).toContain("abc1234")
  expect(prompt).toContain("Finish login tests.")
  expect(prompt).toContain("Leave the original session alone")
  expect(prompt).toContain("read the repository and Git")
})

test("an unknown branch or commit is not invented", () => {
  const prompt = handoffPrompt({ ...job, branch: "", commit: "" })
  expect(prompt).toContain("Not supplied")
})

test("only enabled RHOBEAR models are offered, never the stopped harness", () => {
  expect(handoffModels([
    { providerID: "claude-agent", id: "claude", name: "Claude", enabled: true },
    { providerID: "rhobear", id: "rho", name: "Rho", enabled: true },
    { providerID: "openai", id: "gpt", name: "GPT", enabled: true },
    { providerID: "rhobear", id: "off", name: "Unavailable", enabled: false },
  ]).map((model) => model.id)).toEqual(["rho", "gpt"])
})

test("approval requires a real model, folder, and nonempty summary; no duplicate start", () => {
  expect(canStartHandoff(job, "rho", false)).toBe(true)
  expect(canStartHandoff({ ...job, summary: " " }, "rho", false)).toBe(false)
  expect(canStartHandoff({ ...job, folder: "" }, "rho", false)).toBe(false)
  expect(canStartHandoff(job, undefined, false)).toBe(false)
  expect(canStartHandoff(job, "rho", true)).toBe(false)
})
