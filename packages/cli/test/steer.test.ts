import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { InMemoryTransport, type JSONRPCMessage } from "@modelcontextprotocol/server"
import type { OpenRhoClient } from "@openrho/client"
import { askingRules } from "../src/steer/rules"
import { makeServer } from "../src/steer/server"

let root = ""
beforeAll(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "steer-")))
  await mkdir(path.join(root, "home/shop/src"), { recursive: true })
  await mkdir(path.join(root, "home/private"))
  await mkdir(path.join(root, "home/settings"))
  await symlink(path.join(root, "home/private"), path.join(root, "home/shop/way-out"))
})
afterAll(() => rm(root, { recursive: true, force: true }))

/** The parts of the service the tools use, with what each test wants to see in them. */
function fake(state: {
  enabled?: boolean
  metadata?: Record<string, unknown>
  requests?: { sessionID: string; action: string; resources: string[] }[]
  parents?: Record<string, string>
  inbox?: number[]
  outcome?: string
}) {
  const calls: { name: string; input: unknown }[] = []
  const record = (name: string, value: unknown) => async (input: unknown) => {
    calls.push({ name, input })
    return value
  }
  const session = (id: string) => ({
    id,
    parentID: state.parents?.[id],
    metadata: state.metadata,
    outcome: state.outcome ?? "succeeded",
    location: { directory: path.join(root, "home/shop") },
    time: { created: 0, updated: 0 },
  })
  const client = {
    experimental: { sharing: { get: async () => ({ enabled: state.enabled ?? true }) } },
    project: {
      list: async () => [
        { canonical: path.join(root, "home/shop"), sandboxes: [] },
        { canonical: path.join(root, "home"), sandboxes: [] },
        { canonical: path.join(root, "home/settings"), sandboxes: [] },
      ],
    },
    agent: {
      list: async () => ({
        data: [
          {
            id: "build",
            mode: "primary",
            permissions: [
              { action: "*", resource: "*", effect: "allow" },
              { action: "shell", resource: "git push*", effect: "deny" },
              { action: "read", resource: "*.env", effect: "ask" },
            ],
          },
        ],
      }),
    },
    model: {
      list: async () => ({
        data: [{ id: "small", providerID: "own", name: "Small", enabled: true, limit: { context: 0, output: 0 } }],
      }),
    },
    session: {
      create: record("create", session("ses_new")),
      prompt: record("prompt", {}),
      interrupt: record("interrupt", {}),
      get: async (input: { sessionID: string }) => session(input.sessionID),
      form: { list: async () => [] },
      inbox: { list: async () => Array.from({ length: state.inbox?.shift() ?? 0 }) },
      active: async () => ({}),
    },
    permission: { request: { list: async () => ({ data: state.requests ?? [] }) } },
    message: {
      list: async () => ({
        data: [
          {
            type: "assistant",
            content: [
              { type: "reasoning", text: "hm" },
              { type: "text", text: "All done." },
            ],
          },
          { type: "user", text: "Tidy up" },
        ],
        cursor: {},
      }),
    },
  }
  return { calls, client: client as unknown as OpenRhoClient }
}

async function call(client: OpenRhoClient, name: string, input: Record<string, unknown> = {}) {
  const server = makeServer({
    connect: async () => client,
    home: path.join(root, "home"),
    settings: path.join(root, "home/settings"),
    ready: async () => {},
    pollMs: 1,
  })
  const [here, there] = InMemoryTransport.createLinkedPair()
  const waiting = new Map<unknown, (message: JSONRPCMessage) => void>()
  here.onmessage = (message) => "id" in message && waiting.get(message.id)?.(message)
  await server.connect(there)
  await here.start()
  const ask = (id: number, method: string, params: Record<string, unknown>) =>
    new Promise<any>((resolve) => {
      waiting.set(id, resolve)
      void here.send({ jsonrpc: "2.0", id, method, params })
    })
  await ask(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "1" },
  })
  await here.send({ jsonrpc: "2.0", method: "notifications/initialized" })
  const { result } = await ask(
    2,
    name === "tools" ? "tools/list" : "tools/call",
    name === "tools" ? {} : { name, arguments: input },
  )
  await server.close()
  if (name === "tools") return result
  const text: string = result.content[0].text
  return result.isError ? { error: text } : JSON.parse(text)
}

test("while sharing is off every tool refuses, and nothing starts", async () => {
  const { client, calls } = fake({ enabled: false })
  const folder = path.join(root, "home/shop")
  expect((await call(client, "start_chat", { folder, message: "hi" })).error).toContain("not shared")
  expect((await call(client, "list_chats")).error).toContain("not shared")
  expect(calls).toEqual([])
})

test("the tools are listed with what they do", async () => {
  const { tools } = await call(fake({}).client, "tools")
  expect(tools.map((tool: { name: string }) => tool.name)).toContain("start_chat")
  const start = tools.find((tool: { name: string }) => tool.name === "start_chat")
  expect(start.annotations.readOnlyHint).toBe(false)
  expect(start.inputSchema).toMatchObject({ type: "object", required: ["folder", "message"] })
})

test("a chat starts with rules that ask", async () => {
  const { client, calls } = fake({})
  const folder = path.join(root, "home/shop/src")
  expect(await call(client, "start_chat", { folder, message: "Tidy up" })).toEqual({ chat: "ses_new", folder })
  expect(calls.map((item) => item.name)).toEqual(["create", "prompt"])
  const created = calls[0]!.input as { permissions: unknown[]; metadata: unknown }
  expect(created.permissions[0]).toEqual({ action: "*", resource: "*", effect: "ask" })
  expect(created.metadata).toEqual({ startedByAgent: true })
})

test("a chat only starts in a folder the person opened", async () => {
  const { client, calls } = fake({})
  for (const folder of ["home/private", "home/settings", "home/shop/way-out", "home", "home/shop/none"])
    expect((await call(client, "start_chat", { folder: path.join(root, folder), message: "x" })).error).toBeString()
  expect((await call(client, "start_chat", { folder: "shop", message: "x" })).error).toContain("full path")
  expect(calls).toEqual([])
})

test("an unknown model is refused instead of replaced", async () => {
  const { client, calls } = fake({})
  const input = { folder: path.join(root, "home/shop"), message: "x" }
  expect((await call(client, "start_chat", { ...input, model: "own/big" })).error).toContain("no such model")
  expect(calls).toEqual([])
  expect((await call(client, "start_chat", { ...input, model: "own/small" })).chat).toBe("ses_new")
})

test("the person's own chats can be read, not written to or stopped", async () => {
  const theirs = fake({})
  expect((await call(theirs.client, "send_message", { chat: "ses_1", message: "x" })).error).toContain("own chat")
  expect((await call(theirs.client, "stop_chat", { chat: "ses_1" })).error).toContain("own chat")
  expect(theirs.calls).toEqual([])
  expect((await call(theirs.client, "read_chat", { chat: "ses_1" })).messages).toEqual([
    { from: "person", text: "Tidy up" },
    { from: "openrho", text: "All done." },
  ])
  const started = fake({ metadata: { startedByAgent: true } })
  expect((await call(started.client, "send_message", { chat: "ses_1", message: "x" })).sent).toBe(true)
})

test("waiting ends with the answer, or with what the person is asked, also for a subagent", async () => {
  expect(await call(fake({ inbox: [1, 1, 0] }).client, "wait_for_chat", { chat: "ses_1" })).toEqual({
    state: "done",
    answer: "All done.",
  })
  expect(await call(fake({ inbox: [1] }).client, "wait_for_chat", { chat: "ses_1", seconds: 0 })).toEqual({
    state: "working",
  })
  const requests = [
    { sessionID: "ses_child", action: "shell", resources: ["npm test"] },
    { sessionID: "ses_other", action: "shell", resources: ["ls"] },
  ]
  expect(
    await call(fake({ requests, parents: { ses_child: "ses_1" } }).client, "wait_for_chat", { chat: "ses_1" }),
  ).toEqual({
    state: "asks",
    asks: ["shell: npm test"],
  })
})

test("the person's own denials and asks stay in force", () => {
  const rules = askingRules({
    permissions: [
      { action: "*", resource: "*", effect: "allow" },
      { action: "shell", resource: "git push*", effect: "deny" },
      { action: "read", resource: "*.env", effect: "ask" },
    ],
  })
  const last = (action: string, resource: string) =>
    rules.findLast((rule) => new Bun.Glob(rule.action).match(action) && new Bun.Glob(rule.resource).match(resource))
      ?.effect
  expect(last("shell", "git push origin")).toBe("deny")
  expect(last("shell", "npm test")).toBe("ask")
  expect(last("edit", "a.ts")).toBe("ask")
  expect(last("read", "a.ts")).toBe("allow")
  expect(last("read", ".env")).toBe("ask")
  expect(last("automation_create", "x")).toBe("deny")
})
