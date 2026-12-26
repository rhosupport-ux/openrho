import { describe, expect, it } from "bun:test"
import { Harness } from "@openrho/core/session/harness/harness"
import { ClaudeHarness } from "@openrho/core/session/harness/claude"

const SESSION_ID = "c1111111-2222-3333-4444-555555555555"

const u1 = Date.parse("2026-12-10T10:00:00.000Z")
const a1 = Date.parse("2026-12-10T10:00:05.000Z")
const a2 = Date.parse("2026-12-10T10:00:08.000Z")
const u2 = Date.parse("2026-12-10T10:00:09.000Z")
const a3 = Date.parse("2026-12-10T10:00:20.000Z")

const base = {
  isSidechain: false,
  userType: "external",
  cwd: "/work/shop",
  sessionId: SESSION_ID,
  version: "2.0.76",
}

const FIXTURE = [
  { type: "summary", summary: "Fix the login redirect loop", leafUuid: "a3" },
  {
    ...base,
    parentUuid: null,
    gitBranch: "main",
    type: "user",
    uuid: "u1",
    timestamp: new Date(u1).toISOString(),
    message: { role: "user", content: "The login page keeps redirecting in a loop. Fix it." },
  },
  {
    ...base,
    parentUuid: "u1",
    type: "assistant",
    uuid: "a1",
    timestamp: new Date(a1).toISOString(),
    requestId: "req_1",
    message: {
      role: "assistant",
      model: "claude-opus-4-5",
      content: [{ type: "thinking", thinking: "Let me look at the redirect code.", signature: "sig" }],
    },
    usage: { input_tokens: 1200, output_tokens: 150, cache_read_input_tokens: 300, cache_creation_input_tokens: 100 },
  },
  {
    ...base,
    parentUuid: "a1",
    type: "assistant",
    uuid: "a2",
    timestamp: new Date(a2).toISOString(),
    requestId: "req_2",
    message: {
      role: "assistant",
      model: "claude-opus-4-5",
      content: [
        { type: "text", text: "I found the loop. Reading the auth router now." },
        { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "/work/shop/src/auth.ts" } },
      ],
    },
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 300, cache_creation_input_tokens: 100 },
  },
  {
    ...base,
    parentUuid: "a2",
    type: "user",
    uuid: "u2",
    timestamp: new Date(u2).toISOString(),
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "export function login() {...}", is_error: false }],
    },
  },
  {
    ...base,
    parentUuid: "u2",
    type: "assistant",
    uuid: "a3",
    timestamp: new Date(a3).toISOString(),
    requestId: "req_3",
    message: {
      role: "assistant",
      model: "claude-opus-4-5",
      content: [{ type: "text", text: "Fixed: the guard now checks the session cookie before redirecting." }],
    },
    usage: { input_tokens: 2000, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  },
  // Sidechains are subagent plumbing, not the conversation a person had.
  {
    ...base,
    parentUuid: "a3",
    isSidechain: true,
    type: "user",
    uuid: "s1",
    timestamp: "2026-12-10T10:00:30.000Z",
    message: { role: "user", content: "sidechain must be skipped" },
  },
]
  .map((line) => JSON.stringify(line))
  .join("\n")

describe("ClaudeHarness.parse", () => {
  it("parses a Claude Code transcript", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)
    expect(parsed).toBeDefined()
    expect(parsed!.harness).toBe("claude")
    expect(parsed!.externalID).toBe(SESSION_ID)
    expect(parsed!.project).toBe("/work/shop")
    expect(parsed!.title).toBe("Fix the login redirect loop")
    expect(parsed!.createdAt).toBe(u1)
    expect(parsed!.lastActiveAt).toBe(a3)
  })

  it("keeps user and assistant turns in order and folds tool results into their tool_use", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    expect(parsed.messages).toEqual([
      { role: "user", text: "The login page keeps redirecting in a loop. Fix it.", at: u1 },
      {
        role: "assistant",
        at: a1,
        completedAt: a1,
        model: "claude-opus-4-5",
        parts: [{ type: "reasoning", text: "Let me look at the redirect code." }],
      },
      {
        role: "assistant",
        at: a2,
        completedAt: u2,
        model: "claude-opus-4-5",
        parts: [
          { type: "text", text: "I found the loop. Reading the auth router now." },
          {
            type: "tool",
            id: "toolu_1",
            name: "Read",
            input: { file_path: "/work/shop/src/auth.ts" },
            output: "export function login() {...}",
            isError: false,
            at: a2,
            completedAt: u2,
          },
        ],
      },
      {
        role: "assistant",
        at: a3,
        completedAt: a3,
        model: "claude-opus-4-5",
        parts: [{ type: "text", text: "Fixed: the guard now checks the session cookie before redirecting." }],
      },
    ])
  })

  it("does not surface tool-result-only user entries as messages and skips sidechains", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    const text = parsed.messages.map((message) => (message.role === "user" ? message.text : "")).join("\n")
    expect(text).not.toContain("tool_result")
    expect(text).not.toContain("sidechain")
  })

  it("reads nested usage once when assistant rows repeat an API request", () => {
    const repeated = [
      {
        ...base,
        type: "assistant",
        uuid: "row_1",
        requestId: "shared-request",
        timestamp: new Date(a1).toISOString(),
        message: {
          role: "assistant",
          model: "claude-opus-4-5",
          content: [{ type: "thinking", thinking: "First block" }],
          usage: { input_tokens: 1200, output_tokens: 150, cache_read_input_tokens: 300, cache_creation_input_tokens: 100 },
        },
      },
      {
        ...base,
        type: "assistant",
        uuid: "row_2",
        requestId: "shared-request",
        timestamp: new Date(a2).toISOString(),
        message: {
          role: "assistant",
          model: "claude-opus-4-5",
          content: [{ type: "text", text: "Second block" }],
          usage: { input_tokens: 1200, output_tokens: 150, cache_read_input_tokens: 300, cache_creation_input_tokens: 100 },
        },
      },
    ].map((line) => JSON.stringify(line)).join("\n")
    expect(ClaudeHarness.parse(repeated)?.tokens).toEqual({
      input: 1200,
      output: 150,
      reasoning: 0,
      cache: { read: 300, write: 100 },
    })
  })

  it("sums token usage across assistant entries", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    expect(parsed.tokens).toEqual({
      input: 3200,
      output: 550,
      reasoning: 0,
      cache: { read: 600, write: 200 },
    })
  })

  it("falls back to the first user text for the title", () => {
    const lines = FIXTURE.split("\n").filter((line) => !line.includes('"type":"summary"'))
    const parsed = ClaudeHarness.parse(lines.join("\n"))!
    expect(parsed.title).toBe("The login page keeps redirecting in a loop. Fix it.")
  })

  it("returns undefined when no entry carries a sessionId", () => {
    expect(ClaudeHarness.parse('{"type":"user","message":{"role":"user","content":"hi"}}')).toBeUndefined()
    expect(ClaudeHarness.parse("")).toBeUndefined()
    expect(ClaudeHarness.parse("not json\n{}")).toBeUndefined()
  })
})

describe("Harness.summarize", () => {
  const info = { file: "/home/u/.claude/projects/-work-shop/" + SESSION_ID + ".jsonl", mtimeMs: a3 + 60_000, sizeBytes: 4096 }

  it("counts conversational messages and marks recent files live", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    const summary = Harness.summarize(parsed, info, a3 + 60_000)
    expect(summary).toEqual({
      harness: "claude",
      id: "claude:" + SESSION_ID,
      externalID: SESSION_ID,
      file: info.file,
      project: "/work/shop",
      title: "Fix the login redirect loop",
      createdAt: u1,
      updatedAt: info.mtimeMs,
      messageCount: 4,
      live: true,
      sizeBytes: 4096,
    })
  })

  it("does not mark old files live", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    const summary = Harness.summarize(parsed, info, a3 + 60_000 + Harness.LIVE_WINDOW_MS + 1)
    expect(summary.live).toBe(false)
  })

  it("falls back to the file's directory slug when the transcript names no project", () => {
    const parsed = ClaudeHarness.parse(FIXTURE)!
    const summary = Harness.summarize({ ...parsed, project: undefined }, info, a3 + 60_000)
    expect(summary.project).toBe("-work-shop")
  })
})

describe("the title of a chat brought over", () => {
  const line = (content: string, more: object = {}) => ({
    ...base,
    type: "user",
    uuid: content,
    timestamp: new Date(u1).toISOString(),
    message: { role: "user", content },
    ...more,
  })
  const title = (lines: object[]) => ClaudeHarness.parse(lines.map((l) => JSON.stringify(l)).join("\n"))?.title
  const noise = [
    line("<task-notification>x</task-notification>"),
    line("This session is being continued from a previous conversation.", { isCompactSummary: true }),
  ]

  it("leaves out the wrappers the tool files under the person's name", () => {
    const messages = ClaudeHarness.parse(
      [
        line("<task-notification>\n<task-id>a1</task-id>\n</task-notification>"),
        line("<system-reminder>\nbe careful\n</system-reminder>"),
        line("<div> is what I want around it"),
      ]
        .map((l) => JSON.stringify(l))
        .join("\n"),
    )?.messages
    expect(messages?.map((m) => (m.role === "user" ? m.text : m.role))).toEqual(["<div> is what I want around it"])
  })

  it("is never a wrapper or a summary the tool wrote itself", () => {
    expect(title([...noise, line("Sort the receipts")])).toBe("Sort the receipts")
  })

  it("is the tool's own title, else the person's newest words", () => {
    const newest = { type: "last-prompt", sessionId: SESSION_ID, lastPrompt: "Now the March ones" }
    expect(title([line("Sort the receipts"), newest])).toBe("Now the March ones")
    expect(title([line("Sort the receipts"), newest, { type: "ai-title", sessionId: SESSION_ID, aiTitle: "Receipts" }])).toBe(
      "Receipts",
    )
  })
})
