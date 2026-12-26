import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { createHash } from "crypto"
import { DateTime, Effect } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { AbsolutePath } from "@openrho/core/schema"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionHarness } from "@openrho/core/session/harness/service"
import { SessionInbox } from "@openrho/core/session/inbox"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionStore } from "@openrho/core/session/store"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { SessionMessageTable } from "@openrho/core/session/sql"
import { SessionMessage } from "@openrho/core/session/message"
import { InstructionEntry } from "@openrho/core/session/instruction-entry"
import { Project } from "@openrho/core/project"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { testEffect } from "./lib/effect"
import { globalProjectNode } from "./lib/project"
import { promptLocationNode } from "./fixture/prompt-location"
import { tmpdirScoped } from "./fixture/tmpdir"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionProjector.node,
      SessionStore.node,
      SessionInbox.node,
      Session.node,
      SessionTransfer.node,
      SessionHarness.node,
      InstructionEntry.node,
    ]),
    [
      Bus.node.replace(Bus.configured({ persist: true })),
      Project.node.replace(globalProjectNode),
      LocationServiceMap.node.replace(promptLocationNode),
      SessionExecution.node.replace(SessionExecution.noopLayer),
    ],
  ),
)

const CLAUDE_A = "aaaaaaaa-1111-2222-3333-444444444444"
const CLAUDE_B = "bbbbbbbb-1111-2222-3333-444444444444"
const CODEX = "dddddddd-1111-2222-3333-444444444444"
const CODEX_RESPONSE = "dddddddd-1111-2222-3333-444444444445"
const CODEX_MARKUP = "dddddddd-1111-2222-3333-444444444446"
const CLAUDE_CHILD = "eeeeeeee-1111-2222-3333-444444444444"
const CLAUDE_SIDE = "eeeeeeee-1111-2222-3333-444444444445"
const CODEX_AGENTS = "dddddddd-1111-2222-3333-444444444447"
const CODEX_LONE = "dddddddd-1111-2222-3333-444444444448"
const CLAUDE_CONFLICT = "ffffffff-1111-2222-3333-444444444444"

const claude = (sessionID: string, text: string, ts: string) =>
  [
    { type: "summary", summary: `Claude chat ${text}`, leafUuid: "a1" },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: sessionID,
      version: "2.0.76",
      type: "user",
      uuid: "u1",
      timestamp: ts,
      message: { role: "user", content: text },
    },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: sessionID,
      version: "2.0.76",
      type: "assistant",
      uuid: "a1",
      timestamp: ts,
      requestId: "req_1",
      message: {
        role: "assistant",
        model: "claude-opus-4-5",
        content: [
          { type: "text", text: "On it." },
          { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "/work/shop/src/auth.ts" } },
          { type: "tool_use", id: "toolu_open", name: "Shell", input: { command: "sleep" } },
          { type: "tool_use", id: "toolu_error", name: "Write", input: { file_path: "/work/shop/x" } },
        ],
      },
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 },
    },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: sessionID,
      version: "2.0.76",
      type: "user",
      uuid: "u2",
      timestamp: ts,
      message: {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "toolu_1", content: "file body", is_error: false },
          { type: "tool_result", tool_use_id: "toolu_error", content: "permission denied", is_error: true },
        ],
      },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n")

const codex = (sessionID: string, text: string, ts: string) =>
  [
    {
      timestamp: ts,
      type: "session_meta",
      payload: { id: sessionID, timestamp: ts, cwd: "/work/shop", originator: "codex_cli_rs", model: "gpt-5.2-codex" },
    },
    {
      timestamp: ts,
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
      timestamp: ts,
      type: "response_item",
      payload: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: "<user_instructions>\nKeep answers brief.\n</user_instructions>" }],
      },
    },
    {
      timestamp: ts,
      type: "response_item",
      payload: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: "<turn_aborted>\nThe previous turn was interrupted.\n</turn_aborted>" }],
      },
    },
    {
      timestamp: ts,
      type: "response_item",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
    },
    {
      timestamp: new Date(Date.parse(ts) + 1).toISOString(),
      type: "event_msg",
      payload: { type: "user_message", message: text },
    },
    {
      timestamp: ts,
      type: "response_item",
      payload: { type: "function_call", name: "shell", arguments: '{"cmd":"pwd"}', call_id: "call_codex" },
    },
    {
      timestamp: ts,
      type: "response_item",
      payload: { type: "function_call_output", call_id: "call_codex", output: "/work/shop" },
    },
    {
      timestamp: ts,
      type: "response_item",
      payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done." }] },
    },
    {
      timestamp: new Date(Date.parse(ts) + 1).toISOString(),
      type: "event_msg",
      payload: { type: "agent_message", message: "Done." },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n")

const write = async (root: string, rel: string, text: string, mtime: number) => {
  const file = path.join(root, rel)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, text)
  await fs.utimes(file, mtime / 1000, mtime / 1000)
}

/** Every file under root with its content hash: the foreign harness folders must be byte-identical after import. */
const snapshot = async (root: string): Promise<Record<string, string>> => {
  const out: Record<string, string> = {}
  const walk = async (dir: string) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else
        out[path.relative(root, full)] = createHash("sha256")
          .update(await fs.readFile(full))
          .digest("hex")
    }
  }
  await walk(root)
  return out
}

const T_OLD = Date.parse("2026-11-01T10:00:00.000Z")

const plant = async (home: string, now: number) => {
  await write(
    home,
    path.join(".claude", "projects", "-work-shop", `${CLAUDE_A}.jsonl`),
    claude(CLAUDE_A, "First claude chat", new Date(T_OLD).toISOString()),
    T_OLD,
  )
  await write(
    home,
    path.join(".claude", "projects", "-work-shop", `${CLAUDE_B}.jsonl`),
    claude(CLAUDE_B, "Second claude chat", new Date(T_OLD).toISOString()),
    T_OLD,
  )
  // A valid nested non-sidechain session: only the directory-depth restriction may exclude it.
  await write(
    home,
    path.join(".claude", "projects", "-work-shop", "subagents", `${CLAUDE_CHILD}.jsonl`),
    [
      {
        isSidechain: false,
        sessionId: CLAUDE_CHILD,
        type: "user",
        timestamp: new Date(T_OLD + 1).toISOString(),
        message: { role: "user", content: "child" },
      },
      {
        isSidechain: false,
        sessionId: CLAUDE_CHILD,
        type: "assistant",
        timestamp: new Date(T_OLD + 2).toISOString(),
        message: { role: "assistant", content: [{ type: "text", text: "child only" }] },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
    T_OLD + 10,
  )
  // A sidechain-only file at normal depth: the parser itself must reject it, not the depth limit.
  await write(
    home,
    path.join(".claude", "projects", "-work-shop", `${CLAUDE_SIDE}.jsonl`),
    [
      {
        isSidechain: true,
        sessionId: CLAUDE_SIDE,
        type: "user",
        timestamp: new Date(T_OLD + 1).toISOString(),
        message: { role: "user", content: "sidechain" },
      },
      {
        isSidechain: true,
        sessionId: CLAUDE_SIDE,
        type: "assistant",
        timestamp: new Date(T_OLD + 2).toISOString(),
        message: { role: "assistant", content: [{ type: "text", text: "sidechain only" }] },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
    T_OLD + 10,
  )
  await write(
    home,
    path.join(".codex", "sessions", "2026", "12", "11", `rollout-2026-12-11T09-00-00-${CODEX}.jsonl`),
    codex(CODEX, "Codex chat", new Date(now - 30_000).toISOString()),
    now - 30_000,
  )
}

describe("SessionHarness", () => {
  it.effect("scans, imports and marks origin without writing outside rho's store", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          yield* Effect.promise(() => plant(home, now))
          const before = yield* Effect.promise(() => snapshot(home))

          const harness = yield* SessionHarness.Service
          const scanned = yield* harness.scan({ home, now })
          expect(scanned.sessions).toHaveLength(3)
          expect(scanned.sessions.filter((summary) => summary.externalID === CLAUDE_A)).toHaveLength(1)
          expect(scanned.sessions.some((summary) => summary.file.includes("subagents"))).toBe(false)
          expect(scanned.sessions.some((summary) => summary.externalID === CLAUDE_CHILD)).toBe(false)
          expect(scanned.sessions.some((summary) => summary.externalID === CLAUDE_SIDE)).toBe(false)
          expect(scanned.offer.pending).toBe(true)
          const byHarness = Object.fromEntries(scanned.sessions.map((summary) => [summary.harness, summary]))
          expect(byHarness.claude.live).toBe(false)
          expect(byHarness.claude.project).toBe("/work/shop")
          expect(byHarness.claude.messageCount).toBe(2)
          expect(byHarness.codex.live).toBe(true)

          const report = yield* harness.import({ home, now })
          expect(report.failed).toEqual([])
          expect(report.skipped).toEqual([])
          expect(report.imported).toHaveLength(3)
          for (const entry of report.imported) expect(entry.sessionID.startsWith("ses_")).toBe(true)

          const session = yield* Session.Service
          const importedClaude = report.imported.find((entry) => entry.source.externalID === CLAUDE_A)!
          const info = yield* session.get(importedClaude.sessionID)
          expect(info.title).toBe("Claude chat First claude chat")
          expect(info.location.directory).toBe(AbsolutePath.make("/work/shop"))
          expect(info.tokens).toEqual({ input: 10, output: 5, reasoning: 0, cache: { read: 2, write: 1 } })
          expect(info.time.created).toEqual(DateTime.makeUnsafe(T_OLD))
          const origin = info.metadata?.harness as Record<string, unknown>
          expect(origin).toMatchObject({ name: "claude", id: CLAUDE_A, live: false })
          expect(typeof origin.file).toBe("string")

          const messages = yield* session.messages({ sessionID: importedClaude.sessionID, order: "asc" })
          expect(messages).toHaveLength(2)
          expect(messages[0]).toMatchObject({ type: "user", text: "First claude chat" })
          expect(messages.map((message) => (message.type === "user" ? message.text : ""))).not.toContain("child")
          expect(messages[1]).toMatchObject({
            type: "assistant",
            agent: "claude-code",
            model: { providerID: "anthropic", id: "claude-opus-4-5" },
          })
          const assistant = messages[1]!
          if (assistant.type !== "assistant") throw new Error("expected assistant")
          expect(assistant.content).toContainEqual({
            type: "tool",
            id: "toolu_1",
            name: "Read",
            executed: true,
            state: {
              status: "completed",
              input: { file_path: "/work/shop/src/auth.ts" },
              content: [{ type: "text", text: "file body" }],
            },
            time: expect.anything(),
          })
          expect(assistant.content).toContainEqual({
            type: "tool",
            id: "toolu_open",
            name: "Shell",
            state: { status: "running", input: { command: "sleep" }, metadata: {} },
            time: { created: expect.anything() },
          })
          expect(assistant.content).toContainEqual({
            type: "tool",
            id: "toolu_error",
            name: "Write",
            executed: true,
            state: {
              status: "error",
              input: { file_path: "/work/shop/x" },
              error: { type: "ToolError", message: "permission denied" },
              content: [{ type: "text", text: "permission denied" }],
            },
            time: expect.anything(),
          })

          // A live foreign session keeps its live marker after import.
          const importedCodex = report.imported.find((entry) => entry.source.externalID === CODEX)!
          const liveInfo = yield* session.get(importedCodex.sessionID)
          expect(liveInfo.title).toBe("Codex chat")
          expect(liveInfo.metadata?.harness).toMatchObject({ name: "codex", id: CODEX, live: true })
          const codexMessages = yield* session.messages({ sessionID: importedCodex.sessionID, order: "asc" })
          expect(codexMessages).toHaveLength(3)
          expect(codexMessages[0]).toMatchObject({ type: "user", text: "Codex chat" })
          expect(codexMessages[1]).toMatchObject({
            type: "assistant",
            content: [
              {
                type: "tool",
                id: "call_codex",
                name: "shell",
                state: { status: "completed", content: [{ type: "text", text: "/work/shop" }] },
              },
            ],
          })

          // The foreign harness folders are byte-identical: scan and import never write there.
          const after = yield* Effect.promise(() => snapshot(home))
          expect(after).toEqual(before)

          const { db } = yield* Database.Service
          yield* Effect.promise(() =>
            write(
              home,
              path.join(".claude", "projects", "-work-shop", `${CLAUDE_CONFLICT}.jsonl`),
              claude(CLAUDE_CONFLICT, "Conflicting session", new Date(T_OLD).toISOString()),
              T_OLD,
            ),
          )
          const colliding = createHash("sha256").update(`claude:${CLAUDE_CONFLICT}`).digest("hex").slice(0, 32)
          const occupied = {
            id: SessionMessage.ID.make(`msg_import_${colliding}_2`),
            session_id: report.imported.find((entry) => entry.source.externalID === CLAUDE_A)!.sessionID,
            type: "user",
            seq: 99,
            data: { text: "occupied message ID", time: { created: DateTime.makeUnsafe(T_OLD) } },
          } as unknown as typeof SessionMessageTable.$inferInsert
          yield* db.insert(SessionMessageTable).values(occupied).run().pipe(Effect.orDie)
          const collision = yield* harness.import({ home, ids: [`claude:${CLAUDE_CONFLICT}`], now })
          expect(collision.failed).toHaveLength(1)
          expect(collision.skipped).toEqual([])
          const conflictFile = path.join(home, ".claude", "projects", "-work-shop", `${CLAUDE_CONFLICT}.jsonl`)
          yield* Effect.promise(() => fs.rm(conflictFile, { force: true }))
          const beforeCollision = yield* Effect.promise(() => snapshot(home))

          // Re-import is a no-op, not a duplicate.
          const again = yield* harness.import({ home, now })
          expect(again.imported).toEqual([])
          expect(again.failed).toEqual([])
          expect(again.skipped).toHaveLength(3)
          const stillAfter = yield* Effect.promise(() => snapshot(home))
          expect(stillAfter).toEqual(beforeCollision)
        }),
      ),
    ),
  )

  it.effect("persists identical single-form Codex messages from separate task turns", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          const ts = new Date(now - 30_000).toISOString()
          const rollout = [
            { timestamp: ts, type: "session_meta", payload: { id: CODEX, cwd: "/work/shop" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_started", turn_id: "turn-a" } },
            { timestamp: ts, type: "event_msg", payload: { type: "user_message", message: "Repeat" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_complete", turn_id: "turn-a" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_started", turn_id: "turn-b" } },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Repeat" }] },
            },
            { timestamp: ts, type: "event_msg", payload: { type: "task_complete", turn_id: "turn-b" } },
          ]
            .map((line) => JSON.stringify(line))
            .join("\n")
          yield* Effect.promise(() =>
            write(
              home,
              path.join(".codex", "sessions", "2026", "12", "11", `rollout-2026-12-11T09-00-00-${CODEX}.jsonl`),
              rollout,
              now - 30_000,
            ),
          )

          const harness = yield* SessionHarness.Service
          const report = yield* harness.import({ home, now })
          expect(report.failed).toEqual([])
          expect(report.imported).toHaveLength(1)
          const messages = yield* Session.Service.pipe(
            Effect.flatMap((session) => session.messages({ sessionID: report.imported[0]!.sessionID, order: "asc" })),
          )
          expect(messages).toHaveLength(2)
          expect(messages.map((message) => (message.type === "user" ? message.text : ""))).toEqual(["Repeat", "Repeat"])
        }),
      ),
    ),
  )

  it.effect("persists response-item-only Codex human input without mirrors", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          const ts = new Date(now - 30_000).toISOString()
          const legacy = [
            { timestamp: ts, type: "session_meta", payload: { id: CODEX_RESPONSE, cwd: "/work/shop" } },
            { timestamp: ts, type: "turn_context", payload: { model: "gpt-5.2-codex" } },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Fix login" }] },
            },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] },
            },
          ]
          const markup = [
            { timestamp: ts, type: "session_meta", payload: { id: CODEX_MARKUP, cwd: "/work/shop" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_started", turn_id: "turn-markup" } },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<div>hello</div>" }] },
            },
            { timestamp: ts, type: "event_msg", payload: { type: "task_complete", turn_id: "turn-markup" } },
          ]
          yield* Effect.promise(() =>
            Promise.all([
              write(
                home,
                path.join(".codex", "sessions", "2026", "12", "11", `rollout-response-${CODEX_RESPONSE}.jsonl`),
                legacy.map((line) => JSON.stringify(line)).join("\n"),
                now - 30_000,
              ),
              write(
                home,
                path.join(".codex", "sessions", "2026", "12", "11", `rollout-markup-${CODEX_MARKUP}.jsonl`),
                markup.map((line) => JSON.stringify(line)).join("\n"),
                now - 30_000,
              ),
            ]),
          )

          const harness = yield* SessionHarness.Service
          const report = yield* harness.import({ home, now })
          expect(report.failed).toEqual([])
          expect(report.imported).toHaveLength(2)
          const session = yield* Session.Service
          const response = report.imported.find((entry) => entry.source.externalID === CODEX_RESPONSE)!
          expect((yield* session.get(response.sessionID)).title).toBe("Fix login")
          expect(yield* session.messages({ sessionID: response.sessionID, order: "asc" })).toMatchObject([
            { type: "user", text: "Fix login" },
            { type: "assistant", content: [{ type: "text", text: "Done" }] },
          ])
          const pasted = report.imported.find((entry) => entry.source.externalID === CODEX_MARKUP)!
          expect((yield* session.get(pasted.sessionID)).title).toBe("<div>hello</div>")
          expect(yield* session.messages({ sessionID: pasted.sessionID, order: "asc" })).toMatchObject([
            { type: "user", text: "<div>hello</div>" },
          ])
        }),
      ),
    ),
  )

  it.effect("persists AGENTS.md-heading response-item input as the human turn without a mirror", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          const ts = new Date(now - 30_000).toISOString()
          // Astra's reproduction: the heading resembles the injection but the payload is a human request.
          const asked =
            "# AGENTS.md instructions for /work/shop\n\nPlease rewrite the following guidance in plain English."
          const answered = [
            { timestamp: ts, type: "session_meta", payload: { id: CODEX_AGENTS, cwd: "/work/shop" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_started", turn_id: "turn-ask" } },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "user", content: [{ type: "input_text", text: asked }] },
            },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] },
            },
            { timestamp: ts, type: "event_msg", payload: { type: "task_complete", turn_id: "turn-ask" } },
          ]
          const lone = [
            { timestamp: ts, type: "session_meta", payload: { id: CODEX_LONE, cwd: "/work/shop" } },
            { timestamp: ts, type: "event_msg", payload: { type: "task_started", turn_id: "turn-lone" } },
            {
              timestamp: ts,
              type: "response_item",
              payload: { type: "message", role: "user", content: [{ type: "input_text", text: asked }] },
            },
            { timestamp: ts, type: "event_msg", payload: { type: "task_complete", turn_id: "turn-lone" } },
          ]
          yield* Effect.promise(() =>
            Promise.all([
              write(
                home,
                path.join(".codex", "sessions", "2026", "12", "11", `rollout-agents-${CODEX_AGENTS}.jsonl`),
                answered.map((line) => JSON.stringify(line)).join("\n"),
                now - 30_000,
              ),
              write(
                home,
                path.join(".codex", "sessions", "2026", "12", "11", `rollout-lone-${CODEX_LONE}.jsonl`),
                lone.map((line) => JSON.stringify(line)).join("\n"),
                now - 30_000,
              ),
            ]),
          )

          const harness = yield* SessionHarness.Service
          const report = yield* harness.import({ home, now })
          expect(report.failed).toEqual([])
          expect(report.imported).toHaveLength(2)
          const session = yield* Session.Service
          const agents = report.imported.find((entry) => entry.source.externalID === CODEX_AGENTS)!
          expect((yield* session.get(agents.sessionID)).title).toBe("# AGENTS.md instructions for /work/shop")
          expect(yield* session.messages({ sessionID: agents.sessionID, order: "asc" })).toMatchObject([
            { type: "user", text: asked },
            { type: "assistant", content: [{ type: "text", text: "Done" }] },
          ])
          // The session with no assistant reply imports instead of silently vanishing.
          const solo = report.imported.find((entry) => entry.source.externalID === CODEX_LONE)!
          expect((yield* session.get(solo.sessionID)).title).toBe("# AGENTS.md instructions for /work/shop")
          expect(yield* session.messages({ sessionID: solo.sessionID, order: "asc" })).toMatchObject([
            { type: "user", text: asked },
          ])
        }),
      ),
    ),
  )

  it.effect("leaves out one file it may not read, and reads every account folder", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          const line = (id: string) =>
            JSON.stringify({
              type: "user",
              sessionId: id,
              cwd: "/work",
              uuid: id,
              timestamp: new Date(now).toISOString(),
              message: { role: "user", content: "Hi" },
            })
          yield* Effect.promise(async () => {
            for (const [folder, id] of [
              [".claude", "11111111-1111-4111-8111-111111111111"],
              [".claude", "22222222-2222-4222-8222-222222222222"],
              [".claude-b", "33333333-3333-4333-8333-333333333333"],
            ] as const) {
              const file = path.join(home, folder, "projects", "-work", `${id}.jsonl`)
              await fs.mkdir(path.dirname(file), { recursive: true })
              await fs.writeFile(file, line(id) + "\n")
              if (id.startsWith("2")) await fs.chmod(file, 0)
            }
          })
          const harness = yield* SessionHarness.Service
          const scanned = yield* harness.scan({ home, now })
          expect(scanned.sessions.map((session) => session.id.slice(0, 8)).sort()).toEqual(["claude:1", "claude:3"])
        }),
      ),
    ),
  )

  it.effect("imports only the picked sessions", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          yield* Effect.promise(() => plant(home, now))
          const harness = yield* SessionHarness.Service
          const picked = yield* harness.import({ home, ids: [`claude:${CLAUDE_A}`], now })
          expect(picked.failed).toEqual([])
          expect(picked.skipped).toEqual([])
          expect(picked.imported.map((entry) => entry.source.externalID)).toEqual([CLAUDE_A])
          const parentMessages = yield* Session.Service.pipe(
            Effect.flatMap((session) => session.messages({ sessionID: picked.imported[0]!.sessionID, order: "asc" })),
          )
          expect(parentMessages[0]).toMatchObject({ type: "user", text: "First claude chat" })
          expect(parentMessages).toHaveLength(2)

          const rest = yield* harness.import({ home, now })
          expect(rest.imported.map((entry) => entry.source.externalID).sort()).toEqual([CLAUDE_B, CODEX].sort())
          expect(rest.skipped.map((entry) => entry.source.externalID)).toEqual([CLAUDE_A])
        }),
      ),
    ),
  )

  it.effect("fails scans when an existing harness root cannot be read but tolerates empty homes", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const harness = yield* SessionHarness.Service
          const empty = yield* harness.scan({ home })
          expect(empty.sessions).toEqual([])
          yield* Effect.promise(() => fs.mkdir(path.join(home, ".claude"), { recursive: true }))
          yield* Effect.promise(() => fs.writeFile(path.join(home, ".claude", "projects"), "not a directory"))
          const result = yield* Effect.exit(harness.scan({ home }))
          expect(result._tag).toBe("Failure")
        }),
      ),
    ),
  )

  it.effect("settles the first-run offer once", () =>
    tmpdirScoped().pipe(
      Effect.flatMap(({ path: home }) =>
        Effect.gen(function* () {
          const now = Date.now()
          yield* Effect.promise(() => plant(home, now))
          const before = yield* Effect.promise(() => snapshot(home))
          const harness = yield* SessionHarness.Service

          expect((yield* harness.scan({ home, now })).offer.pending).toBe(true)
          yield* harness.settleOffer({ home, outcome: "dismissed" })
          expect((yield* harness.scan({ home, now })).offer.pending).toBe(false)

          // Settling the offer writes only rho's own state, never the scanned folders.
          const after = yield* Effect.promise(() => snapshot(home))
          expect(after).toEqual(before)

          // An empty home never offers.
          yield* tmpdirScoped().pipe(
            Effect.flatMap((empty) =>
              Effect.gen(function* () {
                const scanned = yield* harness.scan({ home: empty.path, now })
                expect(scanned.sessions).toEqual([])
                expect(scanned.offer.pending).toBe(false)
              }),
            ),
          )
        }),
      ),
    ),
  )
})
