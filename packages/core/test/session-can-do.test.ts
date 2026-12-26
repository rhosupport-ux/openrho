import { expect, test } from "bun:test"
import { estimateTokens } from "@openrho/core/session/context-usage-classify"
import { SessionCanDo } from "@openrho/core/session/can-do"

const here = {
  tools: ["execute", "shell", "grep", "webfetch", "websearch", "question", "skill"],
  scripted: ["automation.create", "connectors.list"],
  programs: ["ssh", "git", "python3"],
  timezone: "America/Phoenix",
  platform: "linux",
}

const block = (input: Partial<typeof here> = {}) => SessionCanDo.render({ ...here, ...input }) ?? ""

test("each job names its call the way this session has to make it", () => {
  expect(block().split("\n")[0]).toBe("# What you can do here")
  expect(block()).toContain('in `execute`: `return await tools.automation.create({"name":"Morning check"')
  expect(block()).toContain('"cron":"0 7 * * *","tz":"America/Phoenix"')
  expect(block()).toContain('`websearch {"query":')
  expect(block()).toContain('then `webfetch {"url":')
  expect(block()).toContain('`grep {"pattern":"parseDate"}`')
  expect(block()).toContain(`\`shell {"command":"ssh host 'df -h'"}\``)
  expect(block()).toContain('"background":true')
  expect(block()).toContain('`question {"questions":')
  expect(block()).toContain('`skill {"id":')
  expect(block()).toContain("tools.connectors.list(")
  expect(block()).toContain("git, python3. Changed files: `git status --short`.")
  expect(block({ tools: ["automation_create"], scripted: [] })).toContain('`automation_create {"name":')
})

test("short: at most 12 lines", () => {
  expect(block().split("\n").length).toBeLessThanOrEqual(12)
  expect(estimateTokens(block().length)).toBeLessThan(450)
})

test("a tool that is missing has no line", () => {
  expect(block({ scripted: ["connectors.list"] })).not.toContain("automation")
  expect(block({ tools: ["execute", "shell"] })).not.toMatch(/websearch|webfetch|`grep |question|skill/)
  expect(block({ tools: ["read"], scripted: [] })).toBe("")
  // Without `execute` what only works inside it cannot be called.
  expect(block({ tools: ["shell"] })).not.toContain("tools.")
})

test("full Code Mode: search through the shell, a page through fetch, long work by sending the script back", () => {
  const full = block({ tools: ["execute"], scripted: ["shell", "websearch"] })
  expect(full).toContain('return await tools.shell({"command":"git grep -n parseDate"})')
  expect(full).toContain('return (await fetch("https://...")).text()')
  expect(full).toContain('`{"background":true,"code":"return await tools.shell(')
  expect(full).toContain("never inside tools.shell")
  expect(block({ tools: ["execute"], scripted: ["shell"], programs: ["rg", "git"] })).toContain("rg -n parseDate")
  expect(block({ tools: ["execute"], scripted: ["shell"], programs: ["grep"] })).toContain("grep -rn parseDate .")
  // No program to search with, no line that names one.
  expect(block({ tools: ["execute"], scripted: ["shell"], programs: [] })).not.toContain("parseDate")
})

test("without ssh there is no line about another computer", () => {
  expect(block({ programs: ["git"] })).not.toContain("ssh")
  expect(block({ programs: [] })).not.toMatch(/ssh|Programs/)
  expect(block({ tools: ["grep"], scripted: [] })).not.toMatch(/ssh|Programs/)
})

test("Windows' shell gets quotes it understands", () => {
  expect(block({ platform: "win32" })).toContain('ssh host \\"df -h\\"')
})
