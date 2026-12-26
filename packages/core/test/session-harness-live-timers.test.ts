import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { HarnessLive } from "@openrho/core/session/harness/live"

const NOW = Date.parse("2026-12-24T12:00:00.000Z")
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

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "live-"))
})
afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true })
})

const scan = () => HarnessLive.scan({ home, env: {}, now: NOW })


const says = (content: unknown, agoMs: number, more: object = {}) => ({ type: "assistant", sessionId: "aaa", timestamp: new Date(NOW - agoMs).toISOString(), message: { role: "assistant", content }, ...more })
const one = async (lines: unknown[], agoMs = 0) => {
  await register(".claude", "1", { pid: process.pid, sessionId: "aaa", status: "idle", updatedAt: NOW - agoMs })
  await write(".claude/projects/-work-shop/aaa.jsonl", [user("aaa", "Watch the build"), ...lines], agoMs)
  const { agents } = await scan()
  return { state: agents[0]?.state, reason: agents[0]?.reason, until: agents[0]?.until }
}
const wake = (input: object, id = "w") => ({ type: "tool_use", id, name: "ScheduleWakeup", input })
const result = (id = "w") => user("aaa", [{ type: "tool_result", tool_use_id: id, content: "ok" }])
describe("timers and limits that are over", () => {
  it("a loop the agent ended itself is not asleep", async () => {
    expect(await one([says([wake({ stop: true })], 9000), result(), says([{ type: "text", text: "The build is green. All done." }], 8000)])).toMatchObject({ state: "done" })
  })
  it("a question asked after ending the loop needs him", async () => {
    expect(await one([says([wake({ stop: true })], 9000), result(), says([{ type: "text", text: "The build is green. Shall I ship it?" }], 8000)])).toMatchObject({ state: "needs-you" })
  })
  it("a limit hit two days ago is not still waited for", async () => {
    const r = await one([says([{ type: "text", text: "You have hit your limit" }], 2 * 86_400_000, { isApiErrorMessage: true, error: "rate_limit" })], 2 * 86_400_000)
    expect(r.state).not.toBe("sleeps")
  })
  it("a one-time timer that has run is over", async () => {
    const r = await one([says([{ type: "tool_use", id: "c", name: "CronCreate", input: { cron: "0 9 1 1 *", prompt: "look", recurring: false } }], 86_400_000), result("c"), user("aaa", "look", { isMeta: true }), says([{ type: "text", text: "Looked. All is well." }], 3_600_000)])
    expect(r.state).toBe("done")
  })
})
