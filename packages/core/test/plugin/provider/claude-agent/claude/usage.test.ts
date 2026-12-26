import { describe, expect, test } from "bun:test"
import os from "node:os"
import { ClaudeUsage } from "@openrho/core/plugin/provider/claude-agent/claude/usage"
import { FakeClaude } from "../lib/fake-claude"
import { FakeIO } from "../lib/fake-io"

const usage = {
  session: {
    total_cost_usd: 0,
    total_api_duration_ms: 0,
    total_duration_ms: 0,
    total_lines_added: 0,
    total_lines_removed: 0,
    model_usage: {},
  },
  subscription_type: "max",
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 25, resets_at: null },
    seven_day: { utilization: 100, resets_at: null },
  },
  behaviors: null,
}

// Claude's answer to the one control the usage reader sends.
const ask = (): FakeClaude.Step => ({
  type: "exchange",
  input: { type: "control_request", request_id: "usage-1", request: { subtype: "get_usage" } },
  replies: [
    {
      type: "control_response",
      response: { subtype: "success", request_id: "usage-1", response: usage },
    },
  ],
  started: Promise.withResolvers<void>(),
  done: Promise.withResolvers<void>(),
})

describe("what is left of a Claude plan", () => {
  test("asks only for the plan, not for a scan of every transcript", async () => {
    const claude = FakeClaude.make([FakeClaude.expectStartup({ recording: "startup" }), ask()])
    const windows = await ClaudeUsage.read("/home/a/.claude", FakeIO.make({ claude }))
    expect(windows.map((window) => [window.window, window.leftPercent])).toEqual([
      ["five_hour", 75],
      ["week", 0],
    ])
    const asked = claude.runs[0]!.received.filter((message) => message.request?.subtype === "get_usage")
    expect(asked).toHaveLength(1)
    expect(asked[0].request.skip_behaviors).toBe(true)
    claude.check()
  })

  test("never starts Claude for a folder that is not signed in", async () => {
    const claude = FakeClaude.make([FakeClaude.expectStartup({ recording: "startup-logged-out" }), ask()])
    const windows = await ClaudeUsage.read("/home/a/.claude-b", FakeIO.make({ claude }))
    expect(windows).toEqual([])
    expect(claude.runs[0]!.received.some((message) => message.request?.subtype === "get_usage")).toBe(false)
  })

  test("asks from a folder of its own, not from the project OpenRho runs in", async () => {
    const claude = FakeClaude.make([FakeClaude.expectStartup({ recording: "startup" }), ask()])
    await ClaudeUsage.read("/home/a/.claude", FakeIO.make({ claude }))
    expect(claude.runs[0]!.cwd).toBe(os.tmpdir())
  })
})
