import { expect, test } from "bun:test"
import type { SessionMessageAssistant } from "@openrho/client/promise"
import { toolWords, workingNow } from "./working-now"

type Step = Pick<SessionMessageAssistant, "content" | "time">

const step = (...content: unknown[]) => ({ time: { created: 100 }, content }) as unknown as Step

const running = (name: string, input: object, metadata: object = {}) => ({
  type: "tool",
  id: name,
  name,
  time: { created: 300, ran: 310 },
  state: { status: "running", input, metadata },
})

const now = (...content: unknown[]) => workingNow({ connected: true, step: step(...content) })

test("before the first word it waits for the model, and says since when", () => {
  expect(workingNow({ connected: true })).toEqual({ type: "waiting", since: undefined })
  expect(now()).toEqual({ type: "waiting", since: 100 })
})

test("a thought counts the words that came, and stops when the answer starts", () => {
  const thought = { type: "reasoning", text: "First I look.\n Then", time: { created: 200 } }
  expect(now(thought)).toEqual({ type: "thinking", since: 200, words: 4 })
  const done = { ...thought, time: { created: 200, completed: 900 } }
  expect(now(done)).toEqual({ type: "waiting", since: 100 })
  expect(now(done, { type: "text", text: "Here" })).toEqual({ type: "answering" })
})

test("each tool is told by what it does and to what", () => {
  const cases = [
    ["read", { path: "/home/me/notes/knox.md" }, "read", "knox.md"],
    ["write", { path: "C:\\work\\knox.md", content: "x" }, "write", "knox.md"],
    ["webfetch", { url: "https://www.andyfrisella.com/pages/75hard" }, "read", "andyfrisella.com"],
    ["websearch", { query: "75 hard" }, "web", "75 hard"],
    ["grep", { pattern: "abc" }, "search", "abc"],
    ["shell", { command: "npm test\necho done" }, "test", "npm test"],
  ] as const

  for (const [name, input, verb, target] of cases)
    expect(now(running(name, input))).toEqual({ type: "tool", verb, target, since: 310 })
})

test("what it does with other chats is told in words, never by a tool's inner name", () => {
  const said = (name: string, input: object) => {
    const { verb, target } = now(running(name, input)) as { verb: string; target?: string }

    return [verb, target]
  }
  expect(said("openrho.session.start", { title: "Shop page", text: "Look at it" })).toEqual(["open", "Shop page"])
  expect(said("openrho.session.send", { sessionID: "ses_1", text: "Done" })).toEqual(["tell", undefined])
  expect(said("openrho.session.search", { query: "invoice" })).toEqual(["recall", "invoice"])
  expect(said("connectors_on", { name: "Mail" })).toEqual(["may", "Mail"])
  expect(said("mail_search_messages", { query: "new" })).toEqual(["use", "mail search messages"])
  expect(said("use_tool", { name: "mail_search_messages" })).toEqual(["use", "mail search messages"])
  expect(said("openrho.session.move", {})).toEqual(["use", "session move"])
})

test("inside a script it is the call that runs, not the script", () => {
  const toolCalls = [
    { tool: "read", status: "completed", input: { path: "a.md" } },
    { tool: "webfetch", status: "running", input: { url: "https://andyfrisella.com" } },
  ]

  expect(now(running("execute", { code: "…" }, { toolCalls }))).toEqual({
    type: "tool",
    verb: "read",
    target: "andyfrisella.com",
    since: 310,
  })
})

test("a file being written has its name before the call is complete", () => {
  const streaming = (name: string, input: string) => ({
    type: "tool",
    id: "1",
    name,
    time: { created: 300 },
    state: { status: "streaming", input },
  })

  expect(now(streaming("write", '{"path":"/x/knox.md","content":"# Knox\\n\\n- wat'))).toEqual({
    type: "tool",
    verb: "write",
    target: "knox.md",
    since: 300,
    lines: 3,
  })
  expect(now(streaming("write", '{"pa'))).toEqual({ type: "tool", verb: "prepare", since: 300 })
})

test("a lost connection comes before everything, a question before the work", () => {
  const busy = step(running("read", { path: "a.md" }))
  expect(workingNow({ connected: false, blocked: "answer", step: busy })).toEqual({ type: "lost" })
  expect(workingNow({ connected: true, quiet: 50, step: busy })).toEqual({ type: "quiet", since: 50 })
  expect(workingNow({ connected: true, blocked: "approval", step: busy })).toEqual({ type: "asking", what: "approval" })
})

test("what the model's own door says about the wait is what the line says", () => {
  const text = (text: string) => now({ type: "text", text })
  expect(text("> Colab: Asking Google for your machine.\n\n")).toEqual({
    type: "told",
    text: "Asking Google for your machine",
  })
  expect(text("> Colab: Asking Google for your machine.\n\n> Colab: Starting your machine, about 6 minutes.")).toEqual({
    type: "told",
    text: "Starting your machine, about 6 minutes",
  })
  // The first word of the answer ends it.
  expect(text("> Colab: Your machine is on.\n\nHello")).toEqual({ type: "answering" })
  expect(text("> A quote without a speaker")).toEqual({ type: "answering" })
})

const words = (name: string, input: Readonly<Record<string, unknown>> = {}) => toolWords(name, input)

test("the tools of our own connector say what they do, called in a script or by themselves", () => {
  const cases = [
    ["web_search", { query: "75 hard" }, "web", "75 hard", "search"],
    ["web_scrape", { url: "https://www.andyfrisella.com/pages/75hard" }, "read", "andyfrisella.com", "search"],
    ["image_generate", { prompt: "A brown terrier in a tin bath" }, "draw", "A brown terrier in a tin bath", "imagine"],
    // The prompt says what becomes of the picture, not which picture it is.
    ["image_edit", { prompt: "same dog, now with a red towel" }, "change", undefined, "imagine"],
    ["sight_describe", { focus: "the damage on the left door" }, "look", undefined, "vision"],
    ["sight_read", { image_base64: "iVBORw0KGgo" }, "readText", undefined, "vision"],
    ["speech_transcribe", { filename: "talk.mp3", audio_base64: "UklGRg==" }, "writeDown", "talk.mp3", "voice"],
    ["voices_sample", { text: "Hello" }, "speak", undefined, "voice"],
    ["shaperho_make", { prompt: "a brass owl" }, "model", "a brass owl", "model"],
    ["forge_make", { prompt: "a brass owl" }, "model", "a brass owl", "model"],
    ["servers_list", {}, "servers", undefined, "servers"],
    ["knowledge_search", { query: "pricing" }, "knowledge", "pricing", "rhobear-mcp"],
  ] as const

  for (const [name, input, verb, target, mark] of cases)
    for (const raw of [
      `rhobear_${name}`,
      `rhobear.${name}`,
      `rhobear.${name.replace("_", ".")}`,
      `rhobear-search.${name}`,
    ])
      expect([raw, words(raw, input)]).toEqual([raw, target === undefined ? { verb, mark } : { verb, target, mark }])
})

test("a tool of ours that has no words is named, never told as its neighbour", () => {
  expect(words("rhobear.servers_order", {})).toEqual({
    verb: "useFrom",
    target: "servers order",
    connector: "RHOBEAR",
    mark: "servers",
  })
  expect(words("rhobear.voices_list", {})).toEqual({
    verb: "useFrom",
    target: "voices list",
    connector: "RHOBEAR",
    mark: "voice",
  })
  expect(words("rhobear_shaperho_part_add", {})).toEqual({
    verb: "useFrom",
    target: "part add",
    connector: "ShapeRho",
    mark: "model",
  })
  // Found by the one that finds tools, it is still ours. Another maker's and OpenRho's own carry no mark.
  expect(words("use_tool", { name: "rhobear.sight_describe" })).toEqual({ verb: "look", mark: "vision" })
  expect(words("notion.create_page", {})).toEqual({ verb: "useFrom", target: "create page", connector: "Notion" })
  expect(words("websearch", { query: "x" })).toEqual({ verb: "web", target: "x" })
})

test("OpenRho's own tools are no connector's", () => {
  expect(words("generate_image", { prompt: "a fox in snow" })).toEqual({ verb: "draw", target: "a fox in snow" })
  expect(words("generate_video", { prompt: "a fox in snow" })).toEqual({ verb: "film", target: "a fox in snow" })
  expect(words("for_you", { title: "Look" })).toEqual({ verb: "forYou" })
  expect(words("todowrite", {})).toEqual({ verb: "todo" })
  expect(words("question", {})).toEqual({ verb: "askYou" })
  expect(words("question_list", { answers: [] })).toEqual({ verb: "questions" })
  expect(words("request_secret", { name: "KEY" })).toEqual({ verb: "secret" })
  expect(words("automation.create", {})).toEqual({ verb: "use", target: "automation create" })
  expect(words("openrho.worktree_list", {})).toEqual({ verb: "use", target: "worktree list" })
  expect(words("openrho.session.move", {})).toEqual({ verb: "use", target: "session move" })
})

test("a tool of a connector we do not know is named with it; without a dot nobody knows which part is which", () => {
  expect(now(running("notion.create_page", { title: "Shop page" }))).toEqual({
    type: "tool",
    verb: "useFrom",
    target: "create page",
    connector: "Notion",
    since: 310,
  })
  expect(words("my_notes.create_page", {})).toEqual({ verb: "useFrom", target: "create page", connector: "My notes" })
  expect(words("notion_create_page", {})).toEqual({ verb: "use", target: "notion create page" })
})

test("a command is told by what it is for, in its own words", () => {
  const shell = (command: string, description?: string) => words("shell", { command, description })

  expect(shell("ssh rhobear-vps systemctl restart web")).toEqual({
    verb: "ssh",
    target: "systemctl restart web",
    connector: "rhobear-vps",
  })
  expect(shell("ssh build")).toEqual({ verb: "ssh", connector: "build" })
  expect(shell("bun test order")).toEqual({ verb: "test", target: "bun test order" })
  expect(shell("cd app && npm run build")).toEqual({ verb: "build", target: "cd app && npm run build" })
  expect(shell("npm i zod")).toEqual({ verb: "install", target: "npm i zod" })
  expect(shell("git push origin main")).toEqual({ verb: "git", target: "push origin main" })
  // The agent's own description stands in for a long line; the kind still says what it is.
  expect(shell("cd packages/app && bun test src/openrho/working-now.test.ts", "Run the step tests")).toEqual({
    verb: "test",
    target: "Run the step tests",
  })
  expect(shell("ssh web 'cd /srv && ./restart.sh'", "Restart the site")).toEqual({
    verb: "ssh",
    target: "Restart the site",
    connector: "web",
  })
  expect(shell("ls -la")).toEqual({ verb: "run", target: "ls -la" })
})

test("a tool named like one of ours but of another connector stays theirs", () => {
  expect(words("github.web_search", { query: "75 hard" })).toEqual({
    verb: "useFrom",
    target: "web search",
    connector: "Github",
  })
  expect(words("web.search", { query: "75 hard" })).toEqual({ verb: "useFrom", target: "search", connector: "Web" })
  expect(words("rhobearing.web_search", {})).toEqual({ verb: "useFrom", target: "web search", connector: "Rhobearing" })
  expect(words("vault.write", { content: "x" })).toEqual({ verb: "useFrom", target: "write", connector: "Vault" })
})

test("the chats' own vault is looked through", () => {
  expect(words("vault_search", { query: "invoice" })).toEqual({ verb: "recall", target: "invoice" })
  expect(words("vault_find_sessions", { query: "invoice" })).toEqual({ verb: "recall", target: "invoice" })
  expect(words("vault_read_session", { note: "ses_1" })).toEqual({ verb: "read", target: "ses_1" })
  expect(words("vault_recent_handoffs", {})).toEqual({ verb: "recall" })
})

test("a target is one line and short, and a key or a blob is no target at all", () => {
  const huge = "A brown terrier in a tin bath, soap on its nose. ".repeat(100)
  const target = words("rhobear.image_generate", { prompt: huge }).target

  expect(target?.length).toBeLessThanOrEqual(60)
  expect(target).not.toContain("\n")
  expect(target?.endsWith("…")).toBe(true)

  expect(words("rhobear.image_generate", { prompt: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg" })).toEqual({
    verb: "draw",
    mark: "imagine",
  })
  expect(
    words("rhobear.image_generate", {
      prompt: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    }),
  ).toEqual({ verb: "draw", mark: "imagine" })
  expect(
    words("rhobear.image_generate", {
      prompt: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAE\nhQGAhKmMIQAAAABJRU5ErkJggg==",
    }),
  ).toEqual({ verb: "draw", mark: "imagine" })
  expect(words("rhobear.web_search", { query: `sk-${"a".repeat(48)}` })).toEqual({ verb: "web", mark: "search" })
  expect(words("rhobear.web_search", { query: "AbCdEfGhIjKlMnOpQrStUvWxYzAbCdEf" })).toEqual({
    verb: "web",
    mark: "search",
  })
  expect(words("rhobear.web_search", { query: "a".repeat(80) })).toEqual({
    verb: "web",
    target: `${"a".repeat(59)}…`,
    mark: "search",
  })
})

test("an empty call says what the tool does, without a target", () => {
  expect(words("rhobear.web_search", {})).toEqual({ verb: "web", mark: "search" })
  expect(words("rhobear.image_generate", { prompt: "   " })).toEqual({ verb: "draw", mark: "imagine" })
  expect(words("", {})).toEqual({ verb: "use" })
})
