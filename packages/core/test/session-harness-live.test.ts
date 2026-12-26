import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Harness } from "@openrho/core/session/harness/harness"
import { HarnessLive } from "@openrho/core/session/harness/live"

const NOW = Date.parse("2026-12-24T12:00:00.000Z")
const DEAD_PID = 2 ** 22 + 12345
let home: string

const write = async (file: string, lines: unknown[], agoMs = 0) => {
  const full = path.join(home, file)
  await fs.mkdir(path.dirname(full), { recursive: true })
  await fs.writeFile(full, lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n") + "\n")
  const at = new Date(NOW - agoMs)
  await fs.utimes(full, at, at)
}

const user = (sessionId: string, content: unknown, more: object = {}) => ({
  type: "user",
  sessionId,
  cwd: "/work/shop",
  message: { role: "user", content },
  ...more,
})

const register = (folder: string, name: string, more: object) =>
  write(`${folder}/sessions/${name}.json`, [
    { kind: "interactive", entrypoint: "cli", cwd: "/work/shop", updatedAt: NOW - 1000, status: "busy", ...more },
  ])

const event = (at: number, type: string, more: object = {}) => ({
  timestamp: new Date(at).toISOString(),
  type: "event_msg",
  payload: { type, ...more },
})

const rollout = (id: string, extra: unknown[], meta: object = {}) => [
  { type: "session_meta", payload: { id, cwd: "/work/books", ...meta } },
  { type: "response_item", payload: { type: "message", role: "developer", content: "x".repeat(300_000) } },
  event(NOW - 120_000, "task_started"),
  event(NOW - 119_000, "user_message", { message: "Sort the receipts\nand file them" }),
  ...extra,
]

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "live-"))
})
afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true })
})

const scan = (resetAt?: () => number) => HarnessLive.scan({ home, env: {}, now: NOW, resetAt })

describe("Claude sessions on this computer", () => {
  it("says who works and who has finished, on what", async () => {
    await register(".claude", "1", { pid: process.pid, sessionId: "aaa", status: "busy" })
    await register(".claude-b", "2", { pid: process.pid, sessionId: "bbb", status: "idle" })
    await write(".claude/projects/-work-shop/aaa.jsonl", [
      user("aaa", "<command-name>/clear</command-name>"),
      user("aaa", "Caveat: the messages below were generated", { isMeta: true }),
      user("aaa", [{ type: "text", text: "Fix the checkout button\nit is grey" }]),
    ])
    await write(".claude-b/projects/-work-shop/bbb.jsonl", [user("bbb", "Draft the spring mail")])
    const { agents } = await scan()
    expect(agents.map((a) => [a.id, a.state, a.title, a.project])).toEqual([
      ["claude:aaa", "works", "Fix the checkout button", "/work/shop"],
      ["claude:bbb", "unknown", "Draft the spring mail", "/work/shop"],
    ])
  })

  const says = (sessionId: string, text: string, more: object = {}) => ({
    type: "assistant",
    sessionId,
    message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] },
    ...more,
  })
  const calls = (sessionId: string, name: string) => ({
    type: "assistant",
    sessionId,
    message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name, input: {} }] },
  })

  it("says it waits for the person only when it really asks", async () => {
    const sessions: Record<string, [string, unknown[]]> = {
      done: ["idle", [says("done", "All four tests pass.")]],
      asked: ["idle", [says("asked", "Done.\nShall I send it?")]],
      limit: ["idle", [says("limit", "You've hit your limit", { isApiErrorMessage: true, error: "rate_limit" })]],
      choice: ["busy", [calls("choice", "AskUserQuestion")]],
      leave: ["idle", [calls("leave", "Bash")]],
      tool: ["busy", [calls("tool", "Bash")]],
      behind: ["shell", [says("behind", "It runs in the background.")]],
      told: ["waiting", [says("told", "One moment.")]],
    }
    let number = 0
    for (const [id, [status, lines]] of Object.entries(sessions)) {
      await register(".claude", String(++number), { pid: process.pid, sessionId: id, status })
      await write(`.claude/projects/-work-shop/${id}.jsonl`, [user(id, `Job ${id}`), ...lines])
    }
    const { agents } = await scan(() => NOW + 3_600_000)
    expect(Object.fromEntries(agents.map((a) => [a.externalID, a.state]))).toEqual({
      done: "done",
      asked: "needs-you",
      limit: "sleeps",
      choice: "needs-you",
      leave: "needs-you",
      tool: "works",
      behind: "works",
      told: "needs-you",
    })
    expect(agents.map((a) => a.state)).toEqual(["needs-you", "needs-you", "needs-you", "needs-you", "works", "works", "sleeps", "done"])
  })

  it("says what a chat is on now: Claude's title for it, else the person's newest words", async () => {
    const summary = "This session is being continued from a previous conversation that ran out of context."
    const resumed = (id: string) => user(id, summary, { isCompactSummary: true, isVisibleInTranscriptOnly: true })
    const lines: Record<string, unknown[]> = {
      titled: [
        user("titled", "First thing ever asked"),
        { type: "custom-title", sessionId: "titled", customTitle: "Shop site" },
        { type: "ai-title", sessionId: "titled", aiTitle: "Repair the basket page" },
        { type: "last-prompt", sessionId: "titled", lastPrompt: "go on" },
      ],
      named: [resumed("named"), { type: "custom-title", sessionId: "named", customTitle: "Spring mail" }],
      branch: [
        user("branch", "First thing ever asked"),
        { type: "custom-title", sessionId: "branch", customTitle: "Some old words (Branch)" },
        { type: "last-prompt", sessionId: "branch", lastPrompt: "Now the invoices\nall of them" },
        { type: "last-prompt", sessionId: "branch", lastPrompt: "<task-notification>x</task-notification>" },
        user("branch", [{ type: "text", text: "[Request interrupted by user for tool use]" }]),
      ],
      plain: [resumed("plain"), user("plain", "Now the basket page")],
    }
    let number = 0
    for (const [id, entries] of Object.entries(lines)) {
      await register(".claude", String(++number), { pid: process.pid, sessionId: id })
      await write(`.claude/projects/-work-shop/${id}.jsonl`, entries)
    }
    const { agents } = await scan()
    expect(Object.fromEntries(agents.map((a) => [a.externalID, a.title]))).toEqual({
      titled: "Repair the basket page",
      named: "Spring mail",
      branch: "Now the invoices",
      plain: "Now the basket page",
    })
  })

  it("never calls a gone process working, and leaves out OpenRho's own runs", async () => {
    await register(".claude", "1", { pid: DEAD_PID, sessionId: "gone", status: "busy" })
    await register(".claude", "2", { pid: process.pid, sessionId: "ours", entrypoint: "openrho" })
    await write(".claude/projects/-work-shop/gone.jsonl", [user("gone", "Rename the photo folders")], 2 * 3600_000)
    await write(".claude/projects/-work-shop/ours.jsonl", [user("ours", "In OpenRho", { entrypoint: "openrho" })])
    const { agents } = await scan()
    expect(agents.map((a) => [a.id, a.state])).toEqual([["claude:gone", "unknown"]])
  })

  it("without the running-session file, a transcript written just now counts as working", async () => {
    await write(".claude/projects/-work-shop/old.jsonl", [user("old", "Weekly letter")], 60_000)
    await write(".claude/projects/-work-shop/older.jsonl", [user("older", "Long ago")], 3 * 86400_000)
    const { agents } = await scan()
    expect(agents.map((a) => [a.id, a.state])).toEqual([["claude:old", "works"]])
  })
})

describe("Codex sessions on this computer", () => {
  const limits = (used: number, week: number, resets = NOW / 1000 + 3600) => ({
    rate_limits: {
      primary: { used_percent: used, window_minutes: 300, resets_at: resets },
      secondary: { used_percent: week, window_minutes: 10080, resets_at: NOW / 1000 + 86400 },
    },
  })

  it("is working while its turn is open, and its plan is shown as of its last answer", async () => {
    await write(".codex/sessions/2026/12/24/rollout-a-ccc.jsonl", rollout("ccc", [event(NOW - 60_000, "token_count", limits(25, 100))]), 60_000)
    const { agents, plans } = await scan()
    expect(agents.map((a) => [a.id, a.state, a.title, a.project])).toEqual([
      ["codex:ccc", "works", "Sort the receipts", "/work/books"],
    ])
    expect(plans.map((p) => [p.window, p.leftPercent, p.asOf])).toEqual([
      ["five_hour", 75, NOW - 60_000],
      ["week", 0, NOW - 60_000],
    ])
  })

  it("is stopped once its turn ended, and a window that reset since is not shown as still used", async () => {
    await write(
      ".codex/sessions/2026/12/24/rollout-a-ddd.jsonl",
      rollout("ddd", [event(NOW - 90_000, "token_count", limits(90, 40, NOW / 1000 - 10)), event(NOW - 80_000, "task_complete")]),
      80_000,
    )
    const { agents, plans } = await scan()
    expect(agents.map((a) => a.state)).toEqual(["done"])
    expect(plans.map((p) => [p.window, p.leftPercent])).toEqual([
      ["five_hour", undefined],
      ["week", 60],
    ])
  })

  it("shows the newest words, and waits for the person when the turn ended on a question", async () => {
    await write(
      ".codex/sessions/2026/12/24/rollout-a-fff.jsonl",
      rollout("fff", [
        event(NOW - 90_000, "user_message", { message: "Now do the March ones" }),
        event(NOW - 80_000, "task_complete", { last_agent_message: "Two are unreadable. Skip them?" }),
      ]),
      80_000,
    )
    const { agents } = await scan()
    expect(agents.map((a) => [a.state, a.title])).toEqual([["needs-you", "Now do the March ones"]])
  })

  it("leaves helper runs out", async () => {
    await write(".codex/sessions/2026/12/24/rollout-a-eee.jsonl", rollout("eee", [], { source: { subagent: "review" } }))
    expect((await scan()).agents).toEqual([])
  })
})

describe("Kimi Code sessions on this computer", () => {
  const session = async (id: string, state: object, events: object[], agoMs = 0) => {
    const dir = path.join(home, ".kimi-code/sessions/wd_shop", id)
    await write(`.kimi-code/sessions/wd_shop/${id}/state.json`, [{ title: "New Session", cwd: "/work/shop", ...state }])
    await write(`.kimi-code/sessions/wd_shop/${id}/agents/main/wire.jsonl`, events, agoMs)
    return { sessionId: id, sessionDir: dir, workDir: "/work/shop" }
  }
  const prompt = (words: string) => ({ type: "turn.prompt", origin: { kind: "user" }, input: [{ type: "text", text: words }] })
  const ended = (more: object = {}) => ({ type: "turn.ended", reason: "completed", ...more })

  it("says who works, who has finished and who ran into a limit, by its title or the newest words", async () => {
    const rows = [
      await session("busy", {}, [prompt("First ask"), ended(), prompt("Count the chairs")]),
      await session("done", { title: "Spring prices" }, [prompt("Make a price list"), ended()], 60_000),
      await session("full", {}, [prompt("Sort the mail"), ended({ reason: "failed", error: { statusCode: 429 } })], 60_000),
      await session("gone", { archived: true }, [prompt("Old")]),
    ]
    await write(".kimi-code/session_index.jsonl", rows)
    const { agents } = await scan()
    expect(agents.map((a) => [a.id, a.state, a.title, a.project])).toEqual([
      ["kimi:busy", "works", "Count the chairs", "/work/shop"],
      ["kimi:full", "sleeps", "Sort the mail", "/work/shop"],
      ["kimi:done", "done", "Spring prices", "/work/shop"],
    ])
  })
})

describe("Grok Build sessions on this computer", () => {
  const said = (words: string, more: object = {}) => ({
    type: "user",
    content: [{ type: "text", text: `<user_query>\n${words}\n</user_query>` }],
    ...more,
  })
  const answer = (content: string, calls: string[] = []) => ({
    type: "assistant",
    content,
    tool_calls: calls.map((name, i) => ({ id: `c${i}`, name, arguments: "{}" })),
  })
  const session = async (id: string, items: object[], summary: object = {}) => {
    const dir = `.grok/sessions/%2Fwork%2Fshop/${id}`
    await write(`${dir}/summary.json`, [{ info: { id, cwd: "/work/shop" }, session_summary: "", ...summary }])
    await write(`${dir}/chat_history.jsonl`, items)
  }
  const open = (ids: string[], pid = process.pid) =>
    write(".grok/active_sessions.json", [ids.map((session_id) => ({ session_id, pid, cwd: "/work/shop" }))])

  it("says who works, who asks and who has finished, by its title or the newest words", async () => {
    await session("busy", [said("First ask"), answer("Done."), said("Paint the fence")])
    await session("tool", [said("Run the tests"), answer("", ["bash"])])
    await session("ask", [said("Plan the move"), answer("", ["ask_user_question"])])
    await session("done", [said("Weigh it"), answer("It weighs 3 kg.")], { generated_title: "Parcel weight" })
    await session("shut", [said("Was closed mid-turn")])
    await session("helper", [said("Inside job")], { session_kind: "subagent" })
    await open(["busy", "tool", "ask", "done", "helper"])
    const { agents } = await scan()
    expect(Object.fromEntries(agents.map((a) => [a.externalID, [a.state, a.title]]))).toEqual({
      busy: ["works", "Paint the fence"],
      tool: ["works", "Run the tests"],
      ask: ["needs-you", "Plan the move"],
      done: ["done", "Parcel weight"],
      shut: ["unknown", "Was closed mid-turn"],
    })
  })
})

describe("a chat too long to copy whole", () => {
  it("keeps the first line, which says where it ran, and the newest whole lines", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `{"line":${i}}`)
    await write("long.jsonl", lines)
    const file = path.join(home, "long.jsonl")
    const { size } = await fs.stat(file)
    const whole = await HarnessLive.transcriptText(file, size)
    expect(whole).toBe(lines.join("\n") + "\n")
    const newest = (await HarnessLive.transcriptText(file, size, { limit: 100, keep: 50 })).trim().split("\n")
    expect(newest).toEqual(['{"line":0}', '{"line":36}', '{"line":37}', '{"line":38}', '{"line":39}'])
  })
})

describe("what is left of the Claude plan", () => {
  const window = (asOf: number, left: number, account = "a@example.com") => ({
    harness: "claude" as const,
    account,
    window: "five_hour" as const,
    leftPercent: left,
    asOf,
  })

  it("never makes the screen wait, asks again only after a while, and keeps the old answer with its old time", async () => {
    let asked = 0
    let answer: () => Promise<HarnessLive.PlanWindow[]> = async () => [window(NOW, 71)]
    const plans = HarnessLive.keeper(async () => {
      asked++
      return answer()
    })
    expect(plans(["/a"], NOW)).toEqual([])
    await Bun.sleep(1)
    expect(plans(["/a"], NOW + 1000)).toEqual([window(NOW, 71)])
    expect(asked).toBe(1)
    answer = async () => {
      throw new Error("no network")
    }
    plans(["/a"], NOW + 6 * 60_000)
    await Bun.sleep(1)
    expect(plans(["/a"], NOW + 6 * 60_000 + 1)).toEqual([window(NOW, 71)])
    expect(asked).toBe(2)
  })

  it("says a sign-in it never got an answer from is not known, instead of leaving it out", async () => {
    const plans = HarnessLive.keeper(async () => {
      throw new Error("not signed in")
    })
    plans(["/home/a/.claude-b"], NOW)
    await Bun.sleep(1)
    expect(plans(["/home/a/.claude-b"], NOW + 10)).toEqual([
      { harness: "claude", account: ".claude-b", window: "five_hour", asOf: NOW },
    ])
  })

  it("asks one sign-in at a time, and every one of them", async () => {
    let running = 0
    let most = 0
    const asked: string[] = []
    const plans = HarnessLive.keeper(async (dir) => {
      most = Math.max(most, ++running)
      await Bun.sleep(2)
      running--
      asked.push(dir)
      return [window(NOW, 50, dir)]
    })
    plans(["/a", "/b", "/c"], NOW)
    await Bun.sleep(30)
    expect([most, asked]).toEqual([1, ["/a", "/b", "/c"]])
    expect(plans(["/a", "/b", "/c"], NOW + 40).map((p) => p.account)).toEqual(["/a", "/b", "/c"])
  })

  it("shows one account once when two folders sign into it", async () => {
    const plans = HarnessLive.keeper(async (dir) => [window(dir === "/a" ? NOW : NOW + 5, dir === "/a" ? 50 : 49)])
    plans(["/a", "/b"], NOW)
    await Bun.sleep(1)
    expect(plans(["/a", "/b"], NOW + 10).map((p) => p.leftPercent)).toEqual([49])
  })
})

describe("what the first reader found", () => {
  const window = (asOf: number, left: number) => ({
    harness: "claude" as const,
    account: "a@example.com",
    window: "five_hour" as const,
    leftPercent: left,
    asOf,
  })
  let files = 0
  const codex = async (lines: unknown[], agoMs = 60_000) => {
    // A new file each time: a rollout is only ever added to, so what was read of one is kept.
    await fs.rm(path.join(home, ".codex"), { recursive: true, force: true })
    await write(`.codex/sessions/2026/12/24/rollout-${++files}.jsonl`, lines, agoMs)
    return (await scan()).agents
  }
  const meta = { type: "session_meta", payload: { id: "ccc", cwd: "/work/books" } }
  const item = (text: string) => ({
    type: "response_item",
    payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
  })
  const said = (text: string) => event(NOW - 90_000, "user_message", { message: text })
  const started = event(NOW - 120_000, "task_started")
  const done = event(NOW - 70_000, "task_complete", { last_agent_message: "All filed." })

  it("knows a turn is over when a very long line follows its end", async () => {
    const agents = await codex([meta, said("Sort the receipts"), started, done, "x".repeat(300_000)])
    expect(agents.map((a) => a.state)).toEqual(["done"])
  })

  it("keeps the line that starts exactly where the read window starts", async () => {
    const end = JSON.stringify(done)
    const filler = "x".repeat(256 * 1024 - end.length - 2)
    const agents = await codex([meta, said("Sort the receipts"), started, end, filler])
    expect(agents.map((a) => a.state)).toEqual(["done"])
  })

  it("takes Codex's title the way the import reads it", async () => {
    const title = async (...lines: unknown[]) => (await codex([meta, ...lines, started, done])).map((a) => a.title)
    expect(await title(item("Fix login"))).toEqual(["Fix login"])
    expect(await title(said("# Context from my IDE setup:\n\n## My request for Codex:\nSort the receipts"))).toEqual([
      "Sort the receipts",
    ])
    expect(
      await title(
        item("# AGENTS.md instructions for /work/shop\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>"),
        item("<environment_context>\n  <cwd>/x</cwd>\n</environment_context>"),
        said("Sort the receipts"),
      ),
    ).toEqual(["Sort the receipts"])
    expect(await title(said("<div>hello</div>"))).toEqual(["<div>hello</div>"])
  })

  it("reads past a reminder in front of what the person typed", async () => {
    await register(".claude", "1", { pid: process.pid, sessionId: "aaa" })
    await write(".claude/projects/-work-shop/aaa.jsonl", [
      user("aaa", "\n<command-name>/clear</command-name>"),
      user("aaa", "<system-reminder>\nbe brief\n</system-reminder>\n\nFix the checkout button"),
    ])
    expect((await scan()).agents.map((a) => a.title)).toEqual(["Fix the checkout button"])
  })

  it("does not take another user's process, or a reused number, for a running Claude", async () => {
    await register(".claude", "1", { pid: 1, sessionId: "aaa" })
    await register(".claude", "2", { pid: process.pid, procStart: "1", sessionId: "bbb" })
    await write(".claude/projects/-work-shop/aaa.jsonl", [user("aaa", "Rename the photo folders")], 3_600_000)
    await write(".claude/projects/-work-shop/bbb.jsonl", [user("bbb", "Draft the spring mail")], 3_600_000)
    expect((await scan()).agents.map((a) => a.state)).toEqual(["unknown", "unknown"])
  })

  it("asks Windows which program a process number is", async () => {
    await register(".claude", "1", { pid: process.pid, sessionId: "aaa" })
    await write(".claude/projects/-work-shop/aaa.jsonl", [user("aaa", "Fix it")], 3_600_000)
    const as = async (image: string | undefined) =>
      (await HarnessLive.scan({ home, env: {}, now: NOW, image: async () => image })).agents.map((a) => a.state)
    expect(await as("claude.exe")).toEqual(["works"])
    expect(await as("node.exe")).toEqual(["works"])
    expect(await as("notepad.exe")).toEqual(["unknown"])
    expect(await as(undefined)).toEqual(["unknown"])
  })

  it("drops the percent once its window has reset, and keeps an answer an empty one would wipe", async () => {
    const answers = [[{ ...window(NOW, 20), resetsAt: NOW + 60_000 }], []]
    const plans = HarnessLive.keeper(async () => answers.shift() ?? [])
    plans(["/a"], NOW)
    await Bun.sleep(1)
    expect(plans(["/a"], NOW + 1000)[0]?.leftPercent).toBe(20)
    expect(plans(["/a"], NOW + 61_000)[0]).not.toHaveProperty("leftPercent")
    plans(["/a"], NOW + 6 * 60_000)
    await Bun.sleep(1)
    expect(plans(["/a"], NOW + 6 * 60_000 + 1)).toHaveLength(1)
  })

  it("does not let untitled files hide a stopped session", async () => {
    await write(".codex/sessions/2026/12/24/rollout-old.jsonl", [meta, said("Sort the receipts"), done], 3_600_000)
    for (let n = 0; n < 8; n++)
      await write(
        `.codex/sessions/2026/12/24/rollout-${n}.jsonl`,
        [{ type: "session_meta", payload: { id: `n${n}` } }],
        600_000 + n,
      )
    expect((await scan()).agents.map((a) => a.title)).toEqual(["Sort the receipts"])
  })

  it("keeps a long quiet command working, not a quiet turn with nothing running", async () => {
    const call = { type: "response_item", payload: { type: "function_call", call_id: "1", name: "shell" } }
    const out = { type: "response_item", payload: { type: "function_call_output", call_id: "1" } }
    const quiet = 45 * 60_000
    expect((await codex([meta, said("Build it"), started, call], quiet)).map((a) => a.state)).toEqual(["works"])
    expect((await codex([meta, said("Build it"), started, call, out], quiet + 1)).map((a) => a.state)).toEqual([
      "unknown",
    ])
  })
})

describe("why an agent is quiet (line 112)", () => {
  const at = (ago: number) => new Date(NOW - ago).toISOString()
  const reply = (content: unknown[], ago = 60_000, more: object = {}) => ({
    type: "assistant",
    sessionId: "aaa",
    timestamp: at(ago),
    message: { role: "assistant", content },
    ...more,
  })
  const words = (text: string) => ({ type: "text", text })
  const claude = async (status: string | undefined, lines: unknown[], ago = 60_000) => {
    await fs.rm(path.join(home, ".claude"), { recursive: true, force: true })
    if (status) await register(".claude", "1", { pid: process.pid, sessionId: "aaa", status })
    await write(".claude/projects/-work-shop/aaa.jsonl", [user("aaa", "Tidy the shop"), ...lines], ago + ++writes)
    const [agent] = (await scan()).agents
    return [agent?.state, agent?.reason, agent?.until]
  }
  let writes = 0

  it("says why a Claude is quiet, and only what its file shows", async () => {
    expect(await claude("idle", [reply([words("All tidy.")])])).toEqual(["done", undefined, undefined])
    expect(await claude("idle", [reply([words("Shall I paint it too?")])])).toEqual(["needs-you", "question", undefined])
    expect(await claude("waiting", [reply([words("Running it.")])])).toEqual(["needs-you", "permission", undefined])
    const stop = user("aaa", [words("[Request interrupted by user]")])
    expect(await claude("idle", [reply([words("Starting.")]), stop])).toEqual(["broke-off", "stopped", undefined])
    const limit = reply([words("Usage limit reached")], 60_000, { isApiErrorMessage: true, error: "rate_limit" })
    // No reset ahead is known: it has stopped, not fallen asleep.
    expect(await claude("idle", [limit])).toEqual(["broke-off", "limit", undefined])
    const refused = reply([words("Please run /login")], 60_000, { isApiErrorMessage: true, error: "authentication_failed" })
    expect(await claude("idle", [refused])).toEqual(["needs-you", "sign-in", undefined])
    const broke = reply([words("API Error: 400")], 60_000, { isApiErrorMessage: true, error: "invalid_request" })
    expect(await claude("idle", [broke])).toEqual(["broke-off", "error", undefined])
    const wake = { type: "tool_use", id: "w", name: "ScheduleWakeup", input: { delaySeconds: 1800 } }
    const slept = { type: "user", sessionId: "aaa", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "w" }] } }
    expect(await claude("idle", [reply([wake]), slept, reply([words("Back in half an hour.")])])).toEqual([
      "sleeps",
      "timer",
      NOW - 60_000 + 1_800_000,
    ])
    expect(await claude("shell", [reply([words("The build runs.")])])).toEqual(["works", undefined, undefined])
    expect(await claude("idle", [])).toEqual(["unknown", undefined, undefined])
    const half = reply([{ type: "tool_use", id: "t", name: "Bash", input: {} }])
    expect(await claude(undefined, [half], 3_600_000)).toEqual(["unknown", undefined, undefined])
  })

  it("keeps the pull request a chat opened", async () => {
    await register(".claude", "1", { pid: process.pid, sessionId: "aaa", status: "idle" })
    await write(".claude/projects/-work-shop/aaa.jsonl", [
      user("aaa", "Fix the till"),
      { type: "pr-link", sessionId: "aaa", prNumber: 12, prUrl: "https://github.com/acme/shop/pull/12" },
      reply([words("It is up.")]),
    ])
    expect((await scan()).agents[0]?.pr).toEqual({ number: 12, url: "https://github.com/acme/shop/pull/12" })
  })

  it("tells a stopped Codex turn from a finished one and from one nobody can tell", async () => {
    const meta = { type: "session_meta", payload: { id: "ccc", cwd: "/work/books" } }
    let files = 0
    const codex = async (lines: unknown[], agoMs = 60_000) => {
      await fs.rm(path.join(home, ".codex"), { recursive: true, force: true })
      await write(`.codex/sessions/2026/12/24/rollout-w${++files}.jsonl`, [meta, ...lines], agoMs)
      const [agent] = (await scan()).agents
      return [agent?.state, agent?.reason, agent?.until]
    }
    const asked = event(NOW - 90_000, "user_message", { message: "Sort the receipts" })
    const started = event(NOW - 120_000, "task_started")
    expect(await codex([started, asked, event(NOW - 70_000, "turn_aborted")])).toEqual(["broke-off", "stopped", undefined])
    expect(await codex([started, asked], 2 * 3_600_000)).toEqual(["unknown", undefined, undefined])
    const full = {
      timestamp: at(70_000),
      type: "event_msg",
      payload: { type: "token_count", rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: (NOW + 3_600_000) / 1000 } } },
    }
    expect(await codex([started, asked, full, event(NOW - 60_000, "task_complete")])).toEqual([
      "sleeps",
      "limit",
      NOW + 3_600_000,
    ])
  })

  it("keeps what was typed after a slash command, in the chat brought over", () => {
    const sent = "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>look hard at the payment part</command-args>"
    expect(Harness.spoken(sent)).toBe("/review look hard at the payment part")
    expect(Harness.spoken("<command-name>/clear</command-name>\n<command-args></command-args>")).toBeUndefined()
  })
})
