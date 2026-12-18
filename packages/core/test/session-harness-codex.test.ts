import { describe, expect, it } from "bun:test"
import { Harness } from "@opencode/core/session/harness/harness"
import { CodexHarness } from "@opencode/core/session/harness/codex"

const SESSION_ID = "d9999999-8888-7777-6666-555555555555"

const t0 = Date.parse("2026-12-11T09:00:00.000Z")
const t1 = Date.parse("2026-12-11T09:00:02.000Z")
const t2 = Date.parse("2026-12-11T09:00:03.000Z")
const t3 = Date.parse("2026-12-11T09:00:04.000Z")
const t4 = Date.parse("2026-12-11T09:00:05.000Z")
const t5 = Date.parse("2026-12-11T09:00:06.000Z")
const t6 = Date.parse("2026-12-11T09:00:07.000Z")

const FIXTURE = [
  {
    timestamp: new Date(t0).toISOString(),
    type: "session_meta",
    payload: {
      id: SESSION_ID,
      timestamp: new Date(t0).toISOString(),
      cwd: "/work/shop",
      originator: "codex_cli_rs",
      cli_version: "0.55.0",
      source: "cli",
      model: "gpt-5.2-codex",
      git: { branch: "main" },
    },
  },
  {
    timestamp: new Date(t0 + 1000).toISOString(),
    type: "turn_context",
    payload: { cwd: "/work/shop", model: "gpt-5.2-codex" },
  },
  {
    timestamp: new Date(t1).toISOString(),
    type: "user_message",
    payload: { id: "m1", role: "user", content: [{ type: "input_text", text: "Fix the login redirect loop" }] },
  },
  {
    timestamp: new Date(t2).toISOString(),
    type: "agent_reasoning",
    payload: { id: "m2", content: [{ type: "reasoning_text", text: "Reading the auth router." }] },
  },
  {
    timestamp: new Date(t3).toISOString(),
    type: "function_call",
    payload: { id: "m3", name: "shell", arguments: '{"cmd":"ls src"}', call_id: "call_1" },
  },
  {
    timestamp: new Date(t4).toISOString(),
    type: "function_call_output",
    payload: { call_id: "call_1", output: "auth.ts\nlogin.ts" },
  },
  {
    timestamp: new Date(t5).toISOString(),
    type: "agent_message",
    payload: { id: "m4", content: [{ type: "output_text", text: "Fixed the redirect guard." }] },
  },
  // Newer rollouts wrap conversational events in event_msg.
  {
    timestamp: new Date(t6).toISOString(),
    type: "event_msg",
    payload: { type: "agent_message", content: [{ type: "output_text", text: "Also updated the tests." }] },
  },
]
  .map((line) => JSON.stringify(line))
  .join("\n")

const ON_DISK_FIXTURE = [
  {
    timestamp: "2026-12-11T09:00:00.000Z",
    type: "session_meta",
    payload: { id: SESSION_ID, cwd: "/work/shop", model: "gpt-5.2-codex" },
  },
  {
    timestamp: "2026-12-11T09:00:01.000Z",
    type: "response_item",
    payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Inspect the repo" }] },
  },
  {
    timestamp: "2026-12-11T09:00:01.000Z",
    type: "event_msg",
    payload: { type: "user_message", message: "Inspect the repo" },
  },
  {
    timestamp: "2026-12-11T09:00:03.000Z",
    type: "response_item",
    payload: { type: "function_call", name: "shell", arguments: '{"cmd":"pwd"}', call_id: "call_disk" },
  },
  {
    timestamp: "2026-12-11T09:00:04.000Z",
    type: "response_item",
    payload: { type: "function_call_output", call_id: "call_disk", output: "/work/shop" },
  },
  {
    timestamp: "2026-12-11T09:00:05.000Z",
    type: "response_item",
    payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "You are in /work/shop." }] },
  },
  {
    timestamp: "2026-12-11T09:00:05.000Z",
    type: "event_msg",
    payload: { type: "agent_message", message: "You are in /work/shop." },
  },
]
  .map((line) => JSON.stringify(line))
  .join("\n")

describe("CodexHarness.parse", () => {
  it("parses on-disk response items and event messages without duplicating messages", () => {
    const parsed = CodexHarness.parse(ON_DISK_FIXTURE)!
    expect(parsed.messages).toHaveLength(3)
    expect(parsed.messages[0]).toEqual({
      role: "user",
      text: "Inspect the repo",
      at: Date.parse("2026-12-11T09:00:01.000Z"),
    })
    expect(parsed.messages[1]).toMatchObject({
      role: "assistant",
      parts: [{ type: "tool", name: "shell", input: { cmd: "pwd" }, output: "/work/shop" }],
    })
    expect(parsed.messages[2]).toMatchObject({
      role: "assistant",
      parts: [{ type: "text", text: "You are in /work/shop." }],
    })
  })

  it("deduplicates overlapping record forms when only the event timestamps differ", () => {
    const shifted = ON_DISK_FIXTURE.split("\n")
      .map((line) => {
        const record = JSON.parse(line)
        if (record.type === "event_msg") record.timestamp = new Date(Date.parse(record.timestamp) + 1).toISOString()
        return JSON.stringify(record)
      })
      .join("\n")

    const parsed = CodexHarness.parse(shifted)!
    expect(parsed.messages).toHaveLength(3)
    expect(parsed.messages.filter((message) => message.role === "user")).toHaveLength(1)
    expect(
      parsed.messages.filter((message) => message.role === "assistant" && message.parts[0]?.type === "text"),
    ).toHaveLength(1)
  })

  it("keeps single-form messages with identical text in separate task turns", () => {
    const repeated = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-a" },
      },
      {
        timestamp: "2026-12-11T09:00:01.001Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Repeat" },
      },
      {
        timestamp: "2026-12-11T09:00:01.002Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-a" },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-b" },
      },
      {
        timestamp: "2026-12-11T09:00:02.001Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Repeat" }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.002Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-b" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(repeated)!
    expect(parsed.messages).toEqual([
      { role: "user", text: "Repeat", at: Date.parse("2026-12-11T09:00:01.001Z") },
      { role: "user", text: "Repeat", at: Date.parse("2026-12-11T09:00:02.001Z") },
    ])
  })

  it("deduplicates overlapping forms within a task turn despite context checkpoints", () => {
    const paired = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-a" },
      },
      {
        timestamp: "2026-12-11T09:00:01.001Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Repeat" }] },
      },
      { timestamp: "2026-12-11T09:00:01.002Z", type: "turn_context", payload: { model: "gpt-5.2-codex" } },
      { timestamp: "2026-12-11T09:00:01.003Z", type: "turn_context", payload: { model: "gpt-5.2-codex" } },
      {
        timestamp: "2026-12-11T09:00:01.004Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Repeat" },
      },
      {
        timestamp: "2026-12-11T09:00:01.005Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-a" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(paired)!
    expect(parsed.messages).toEqual([{ role: "user", text: "Repeat", at: Date.parse("2026-12-11T09:00:01.001Z") }])
  })

  it("excludes injected user-role context from messages and title selection", () => {
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.001Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            { type: "input_text", text: "<environment_context>\n  <cwd>/work/shop</cwd>\n</environment_context>" },
          ],
        },
      },
      {
        timestamp: "2026-12-11T09:00:00.002Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_text",
              text: "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nRun the focused tests.\n</INSTRUCTIONS>",
            },
          ],
        },
      },
      {
        timestamp: "2026-12-11T09:00:00.003Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-real" },
      },
      {
        timestamp: "2026-12-11T09:00:00.004Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "<user_instructions>\nPrefer concise answers.\n</user_instructions>" }],
        },
      },
      {
        timestamp: "2026-12-11T09:00:00.004Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_text",
              text: "<turn_aborted>\nThe user interrupted the previous turn on purpose.\n</turn_aborted>",
            },
          ],
        },
      },
      {
        timestamp: "2026-12-11T09:00:00.006Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_text",
              text: "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nRun all tests.\n</INSTRUCTIONS>",
            },
            {
              type: "input_text",
              text: "<environment_context>\n  <shell>bash</shell>\n</environment_context>",
            },
          ],
        },
      },
      {
        timestamp: "2026-12-11T09:00:01.001Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "Why does the login redirect loop?" }],
        },
      },
      {
        timestamp: "2026-12-11T09:00:01.002Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Why does the login redirect loop?" },
      },
      {
        timestamp: "2026-12-11T09:00:01.003Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-real" },
      },
      {
        timestamp: "2026-12-11T09:00:01.004Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "<div>hello</div>" }],
        },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-follow-up" },
      },
      {
        timestamp: "2026-12-11T09:00:02.001Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Please update AGENTS.md with the verified test command" },
      },
      {
        timestamp: "2026-12-11T09:00:02.002Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-follow-up" },
      },
      {
        timestamp: "2026-12-11T09:00:03.000Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-pasted-instructions" },
      },
      {
        timestamp: "2026-12-11T09:00:03.001Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_text",
              text: "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nThis excerpt was pasted by the user.\n</INSTRUCTIONS>",
            },
          ],
        },
      },
      {
        timestamp: "2026-12-11T09:00:03.002Z",
        type: "event_msg",
        payload: {
          type: "user_message",
          message:
            "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nThis excerpt was pasted by the user.\n</INSTRUCTIONS>",
        },
      },
      {
        timestamp: "2026-12-11T09:00:03.003Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-pasted-instructions" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.title).toBe("Why does the login redirect loop?")
    expect(parsed.messages).toEqual([
      { role: "user", text: "Why does the login redirect loop?", at: Date.parse("2026-12-11T09:00:01.001Z") },
      { role: "user", text: "<div>hello</div>", at: Date.parse("2026-12-11T09:00:01.004Z") },
      {
        role: "user",
        text: "Please update AGENTS.md with the verified test command",
        at: Date.parse("2026-12-11T09:00:02.001Z"),
      },
      {
        role: "user",
        text: "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nThis excerpt was pasted by the user.\n</INSTRUCTIONS>",
        at: Date.parse("2026-12-11T09:00:03.002Z"),
      },
    ])
  })

  it("normalizes the IDE context wrapper before title selection and overlap matching", () => {
    const request = "Run a Python command that prints hello"
    const wrapped = `# Context from my IDE setup:\n\n## My request for Codex:\n${request}\n`
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.500Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-ide" },
      },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: wrapped }] },
      },
      {
        timestamp: "2026-12-11T09:00:01.001Z",
        type: "event_msg",
        payload: { type: "user_message", message: wrapped },
      },
      {
        timestamp: "2026-12-11T09:00:01.002Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-ide" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.title).toBe(request)
    expect(parsed.messages).toEqual([{ role: "user", text: request, at: Date.parse("2026-12-11T09:00:01.000Z") }])
  })

  it("imports response-item-only human input without task or user-message events", () => {
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      { timestamp: "2026-12-11T09:00:00.500Z", type: "turn_context", payload: { model: "gpt-5.2-codex" } },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Fix login" }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.title).toBe("Fix login")
    expect(parsed.messages).toEqual([
      { role: "user", text: "Fix login", at: Date.parse("2026-12-11T09:00:01.000Z") },
      {
        role: "assistant",
        at: Date.parse("2026-12-11T09:00:02.000Z"),
        completedAt: Date.parse("2026-12-11T09:00:02.000Z"),
        model: "gpt-5.2-codex",
        parts: [{ type: "text", text: "Done" }],
      },
    ])
  })

  it("imports a response-item AGENTS.md-heading message as human input without a mirror", () => {
    // Astra's reproduction: a human request that starts with the AGENTS.md heading but is not
    // the canonical injected payload. There is no user_message mirror in the rollout.
    const text = "# AGENTS.md instructions for /work/shop\n\nPlease rewrite the following guidance in plain English."
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.500Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-agents-heading" },
      },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] },
      },
      {
        timestamp: "2026-12-11T09:00:03.000Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-agents-heading" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.title).toBe("# AGENTS.md instructions for /work/shop")
    expect(parsed.messages).toEqual([
      { role: "user", text, at: Date.parse("2026-12-11T09:00:01.000Z") },
      {
        role: "assistant",
        at: Date.parse("2026-12-11T09:00:02.000Z"),
        completedAt: Date.parse("2026-12-11T09:00:02.000Z"),
        parts: [{ type: "text", text: "Done" }],
      },
    ])
  })

  it("keeps a response-only session whose only message has an AGENTS.md heading", () => {
    // No assistant reply and no user_message mirror: the session must still parse with its human turn.
    const text = "# AGENTS.md instructions for /work/shop\n\nPlease rewrite the following guidance in plain English."
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.500Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-lone" },
      },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-lone" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)
    expect(parsed).toBeDefined()
    expect(parsed!.title).toBe("# AGENTS.md instructions for /work/shop")
    expect(parsed!.messages).toEqual([{ role: "user", text, at: Date.parse("2026-12-11T09:00:01.000Z") }])
  })

  it("imports response items that merely resemble the injected AGENTS.md payload", () => {
    // Partial pastes, quotes and trailing prose are human input, not injected context.
    const partial = "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nBe brief.\n"
    const trailing =
      "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>\n\nWhat does the last rule mean?"
    const quoted = "> # AGENTS.md instructions for /work/shop\n>\n> <INSTRUCTIONS>\n> Be brief.\n> </INSTRUCTIONS>"
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.500Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-resemble" },
      },
      ...[partial, trailing, quoted].map((text, index) => ({
        timestamp: new Date(Date.parse("2026-12-11T09:00:01.000Z") + index * 1000).toISOString(),
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
      })),
      {
        timestamp: "2026-12-11T09:00:05.000Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-resemble" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.messages).toEqual([
      { role: "user", text: partial, at: Date.parse("2026-12-11T09:00:01.000Z") },
      { role: "user", text: trailing, at: Date.parse("2026-12-11T09:00:02.000Z") },
      { role: "user", text: quoted, at: Date.parse("2026-12-11T09:00:03.000Z") },
    ])
  })

  it("still excludes a byte-for-byte canonical AGENTS.md injection without a mirror", () => {
    const canonical = "# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>"
    const sourceless = "# AGENTS.md instructions\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>"
    const rollout = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:00.500Z",
        type: "event_msg",
        payload: { type: "task_started", turn_id: "turn-canonical" },
      },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: canonical }] },
      },
      {
        timestamp: "2026-12-11T09:00:01.500Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: sourceless }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] },
      },
      {
        timestamp: "2026-12-11T09:00:03.000Z",
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-canonical" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(rollout)!
    expect(parsed.title).toBeUndefined()
    expect(parsed.messages).toEqual([
      {
        role: "assistant",
        at: Date.parse("2026-12-11T09:00:02.000Z"),
        completedAt: Date.parse("2026-12-11T09:00:02.000Z"),
        parts: [{ type: "text", text: "Done" }],
      },
    ])
  })

  it("keeps identical messages from separate turns", () => {
    const repeated = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Repeat" }] },
      },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Repeat" },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Same answer" }] },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "event_msg",
        payload: { type: "agent_message", message: "Same answer" },
      },
      { timestamp: "2026-12-11T09:00:03.000Z", type: "turn_context", payload: {} },
      {
        timestamp: "2026-12-11T09:00:04.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Repeat" }] },
      },
      {
        timestamp: "2026-12-11T09:00:04.000Z",
        type: "event_msg",
        payload: { type: "user_message", message: "Repeat" },
      },
      {
        timestamp: "2026-12-11T09:00:05.000Z",
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Same answer" }] },
      },
      {
        timestamp: "2026-12-11T09:00:05.000Z",
        type: "event_msg",
        payload: { type: "agent_message", message: "Same answer" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(repeated)!
    expect(parsed.messages).toHaveLength(4)
    expect(parsed.messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant"])
    expect(parsed.messages.map((message) => message.at)).toEqual([
      Date.parse("2026-12-11T09:00:01.000Z"),
      Date.parse("2026-12-11T09:00:02.000Z"),
      Date.parse("2026-12-11T09:00:04.000Z"),
      Date.parse("2026-12-11T09:00:05.000Z"),
    ])
  })

  it("imports reasoning summaries and event messages without duplicate overlapping records", () => {
    const reasoning = [
      { timestamp: "2026-12-11T09:00:00.000Z", type: "session_meta", payload: { id: SESSION_ID } },
      {
        timestamp: "2026-12-11T09:00:01.000Z",
        type: "response_item",
        payload: { type: "reasoning", summary: [{ type: "summary_text", text: "Inspecting." }] },
      },
      {
        timestamp: "2026-12-11T09:00:01.001Z",
        type: "event_msg",
        payload: { type: "agent_reasoning", message: "Inspecting." },
      },
      {
        timestamp: "2026-12-11T09:00:02.000Z",
        type: "event_msg",
        payload: { type: "agent_reasoning", text: "Next step." },
      },
      {
        timestamp: "2026-12-11T09:00:03.000Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          content: [{ type: "reasoning_text", text: "Response reasoning." }],
        },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")

    const parsed = CodexHarness.parse(reasoning)!
    expect(parsed.messages).toHaveLength(3)
    expect(parsed.messages.map((message) => (message.role === "assistant" ? message.parts : []))).toEqual([
      [{ type: "reasoning", text: "Inspecting." }],
      [{ type: "reasoning", text: "Next step." }],
      [{ type: "reasoning", text: "Response reasoning." }],
    ])
  })

  it("parses a Codex rollout transcript", () => {
    const parsed = CodexHarness.parse(FIXTURE)
    expect(parsed).toBeDefined()
    expect(parsed!.harness).toBe("codex")
    expect(parsed!.externalID).toBe(SESSION_ID)
    expect(parsed!.project).toBe("/work/shop")
    expect(parsed!.title).toBe("Fix the login redirect loop")
    expect(parsed!.createdAt).toBe(t0)
    expect(parsed!.lastActiveAt).toBe(t6)
  })

  it("keeps turns in order and pairs function calls with their output", () => {
    const parsed = CodexHarness.parse(FIXTURE)!
    expect(parsed.messages).toEqual([
      { role: "user", text: "Fix the login redirect loop", at: t1 },
      {
        role: "assistant",
        at: t2,
        completedAt: t2,
        model: "gpt-5.2-codex",
        parts: [{ type: "reasoning", text: "Reading the auth router." }],
      },
      {
        role: "assistant",
        at: t3,
        completedAt: t4,
        model: "gpt-5.2-codex",
        parts: [
          {
            type: "tool",
            id: "call_1",
            name: "shell",
            input: { cmd: "ls src" },
            output: "auth.ts\nlogin.ts",
            isError: false,
            at: t3,
            completedAt: t4,
          },
        ],
      },
      {
        role: "assistant",
        at: t5,
        completedAt: t5,
        model: "gpt-5.2-codex",
        parts: [{ type: "text", text: "Fixed the redirect guard." }],
      },
      {
        role: "assistant",
        at: t6,
        completedAt: t6,
        model: "gpt-5.2-codex",
        parts: [{ type: "text", text: "Also updated the tests." }],
      },
    ])
  })

  it("reports zero tokens; rollouts do not carry a stable usage shape", () => {
    const parsed = CodexHarness.parse(FIXTURE)!
    expect(parsed.tokens).toEqual({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } })
  })

  it("takes the title from history when the rollout has no user message", () => {
    const lines = FIXTURE.split("\n").filter((line) => !line.includes("user_message"))
    const parsed = CodexHarness.parse(lines.join("\n"), { title: "Fix the login redirect loop" })!
    expect(parsed.title).toBe("Fix the login redirect loop")
  })

  it("returns undefined without a session_meta line", () => {
    expect(CodexHarness.parse('{"type":"user_message","payload":{"content":[]}}')).toBeUndefined()
    expect(CodexHarness.parse("")).toBeUndefined()
  })
})

describe("Harness.summarize for codex", () => {
  it("summarizes a rollout file", () => {
    const parsed = CodexHarness.parse(FIXTURE)!
    const info = {
      file: "/home/u/.codex/sessions/2026/12/11/rollout-2026-12-11T09-00-00-" + SESSION_ID + ".jsonl",
      mtimeMs: t6 + 30_000,
      sizeBytes: 2048,
    }
    const summary = Harness.summarize(parsed, info, t6 + 30_000)
    expect(summary).toEqual({
      harness: "codex",
      id: "codex:" + SESSION_ID,
      externalID: SESSION_ID,
      file: info.file,
      project: "/work/shop",
      title: "Fix the login redirect loop",
      createdAt: t0,
      updatedAt: info.mtimeMs,
      messageCount: 5,
      live: true,
      sizeBytes: 2048,
    })
  })
})
