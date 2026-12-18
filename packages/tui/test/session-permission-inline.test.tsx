import { expect, test } from "bun:test"
import type { PermissionRequest, SessionInfo, SessionMessageInfo } from "@opencode/client"
import { createAppFixture } from "./fixture/app"
import { directory, json } from "./fixture/tui-client"

// A tool's permission shows in that tool's card only when the card can answer it; otherwise the full prompt shows.
const session = (id: string, parentID?: string) =>
  ({
    id,
    parentID,
    title: id,
    agent: "build",
    projectID: "proj_test",
    location: { directory },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }) satisfies SessionInfo
const model = { providerID: "fixture", id: "fixture" }
const running = (sessionID: string, part: { id: string; name: string; input: Record<string, unknown> }) =>
  [
    { type: "user", id: `${sessionID}-user`, text: "Do it", time: { created: 0 } },
    {
      type: "assistant",
      id: `${sessionID}-assistant`,
      agent: "build",
      model,
      time: { created: 1 },
      content: [
        {
          type: "tool",
          id: part.id,
          name: part.name,
          time: { created: 1 },
          state: { status: "running", input: part.input, metadata: {} },
        },
      ],
    },
  ] as SessionMessageInfo[]

async function open(input: {
  sessions: SessionInfo[]
  messages: Record<string, SessionMessageInfo[]>
  request: PermissionRequest
  height?: number
  failReplies?: number
}) {
  const root = input.sessions[0]!
  let failuresLeft = input.failReplies ?? 0
  const replies: { id: string; decision: string; message?: string }[] = []
  const prompts: unknown[] = []
  const setup = await createAppFixture({
    width: 100,
    height: input.height ?? 40,
    config: { animations: false, tabs: { mode: "off" } },
    args: { sessionID: root.id },
    fetch: async (url, request) => {
      if (url.pathname === "/api/session")
        return json({
          data: input.sessions.filter((item) => item.parentID === url.searchParams.get("parentID")),
          cursor: {},
        })
      for (const item of input.sessions) {
        if (url.pathname === `/api/session/${item.id}`) return json({ data: item })
        if (url.pathname === `/api/session/${item.id}/message`)
          return json({ data: (input.messages[item.id] ?? []).toReversed(), cursor: {} })
        if (url.pathname === `/api/session/${item.id}/permission`)
          return json({ data: item.id === input.request.sessionID ? [input.request] : [] })
      }
      if (url.pathname.endsWith("/inbox")) return json({ data: [] })
      if (url.pathname === `/api/session/${root.id}/prompt`) prompts.push(await request.json())
      const reply = url.pathname.match(/^\/api\/session\/[^/]+\/permission\/([^/]+)\/reply$/)
      if (reply) {
        if (failuresLeft > 0) {
          failuresLeft--
          return json({ error: { message: "connection reset" } }, { status: 500 })
        }
        replies.push({ id: reply[1]!, ...await request.json() })
        return new Response(null, { status: 204 })
      }
    },
  })
  await setup.ready
  return { setup, replies, prompts }
}

test("an edit's permission shows the full prompt, since its diff card cannot answer it", async () => {
  const root = session("ses_inline_edit")
  const request = {
    id: "per_edit",
    sessionID: root.id,
    action: "edit",
    resources: ["src/retry.ts"],
    save: ["src/retry.ts"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-edit" },
  } satisfies PermissionRequest
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: running(root.id, { id: "call-edit", name: "edit", input: { filePath: "src/retry.ts" } }) },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△"))
  setup.mockInput.pressKey("y")
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "once" }])
}, 20_000)

test("a subagent's tool permission shows the full prompt in the parent, where no card of that tool is shown", async () => {
  const root = session("ses_inline_root")
  const child = session("ses_inline_child", root.id)
  const request = {
    id: "per_child_tool",
    sessionID: child.id,
    action: "shell",
    resources: ["echo CHILD_TOOL"],
    source: { type: "tool", messageID: `${child.id}-assistant`, id: "call-child" },
  } satisfies PermissionRequest
  const { setup } = await open({
    sessions: [root, child],
    messages: {
      [root.id]: [],
      [child.id]: running(child.id, { id: "call-child", name: "shell", input: { command: "echo CHILD_TOOL" } }),
    },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△") && frame.includes("echo CHILD_TOOL"))
}, 20_000)

test("a command's permission shows in its card with the scope Always allow would save, and only there", async () => {
  const root = session("ses_inline_shell")
  const request = {
    id: "per_shell",
    sessionID: root.id,
    action: "shell",
    resources: ["git push -u origin retry-delay", "git status --short"],
    save: ["git push *"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-push" },
  } satisfies PermissionRequest
  const { setup, replies } = await open({
    sessions: [root],
    messages: {
      [root.id]: running(root.id, {
        id: "call-push",
        name: "shell",
        input: { command: "git push -u origin retry-delay", description: "Push the changes to GitHub" },
      }),
    },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Push the changes to GitHub?") && frame.includes("git push *"))
  expect(setup.captureCharFrame()).not.toContain("△")
  expect(setup.captureCharFrame()).toContain("git status --short")
  // There is no hidden selection to submit while only the card is visible.
  setup.mockInput.pressKey("right")
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(replies).toEqual([])
  setup.mockInput.pressKey("y")
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "once" }])
}, 20_000)

test("a patch's permission shows the full prompt too", async () => {
  const root = session("ses_inline_patch")
  const request = {
    id: "per_patch",
    sessionID: root.id,
    action: "edit",
    resources: ["src/a.ts", "src/b.ts"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-patch" },
  } satisfies PermissionRequest
  const { setup } = await open({
    sessions: [root],
    messages: { [root.id]: running(root.id, { id: "call-patch", name: "apply_patch", input: { patchText: "" } }) },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△"))
}, 20_000)

test("scrolled away from a command's card, its permission shows the full prompt until the reader is back", async () => {
  const root = session("ses_inline_away")
  const request = {
    id: "per_away",
    sessionID: root.id,
    action: "shell",
    resources: ["git push"],
    save: ["git push *"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-away" },
  } satisfies PermissionRequest
  const earlier = Array.from({ length: 30 }, (_, index) => [
    { type: "user", id: `u${index}`, text: `Question ${index}`, time: { created: 0 } },
    {
      ...{ type: "assistant", id: `a${index}`, agent: "build", model, finish: "stop" },
      time: { created: 0, completed: 0 },
      content: [{ type: "text", text: `Answer ${index}` }],
    },
  ]).flat() as SessionMessageInfo[]
  const { setup, replies } = await open({
    sessions: [root],
    messages: {
      [root.id]: [
        ...earlier,
        ...running(root.id, { id: "call-away", name: "shell", input: { command: "git push", description: "Push" } }),
      ],
    },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Push?") && !frame.includes("△"))
  for (let tick = 0; tick < 5; tick++) await setup.mockMouse.scroll(10, 5, "up")
  const fallback = await setup.waitForFrame((frame) => frame.includes("Jump to latest") && frame.includes("△"))
  const lines = fallback.split("\n")
  const row = lines.findIndex((line) => line.includes("Jump to latest"))
  await setup.mockMouse.click(lines[row]!.indexOf("Jump to latest") + 1, row)
  await setup.waitForFrame((frame) => frame.includes("Push?") && frame.includes("git push *") && !frame.includes("△"))
  setup.mockInput.pressKey("a")
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "always" }])
}, 20_000)

test("typing in the inline permission composer denies with the instruction and sends no prompt", async () => {
  const root = session("ses_inline_typed_deny")
  const request = {
    id: "per_typed_deny",
    sessionID: root.id,
    action: "shell",
    resources: ["git status"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-status" },
  } satisfies PermissionRequest
  const { setup, replies, prompts } = await open({
    sessions: [root],
    messages: { [root.id]: running(root.id, {
      id: "call-status", name: "shell", input: { command: "git status", description: "Check git status" },
    }) },
    request,
  })
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("Check git status?") && !value.includes("△"))
  const lines = frame.split("\n")
  const row = lines.findIndex((line) => line.includes("Answer above"))
  expect(row).toBeGreaterThanOrEqual(0)
  await setup.mockMouse.click(lines[row]!.indexOf("Answer above") + 1, row)
  await setup.mockInput.typeText("Wait for my next instruction.")
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(replies).toEqual([{ id: request.id, decision: "reject", message: "Wait for my next instruction." }])
  expect(prompts).toEqual([])
}, 20_000)

test("a typed denial survives a failed reply, so the retry sends the same words", async () => {
  const root = session("ses_inline_deny_retry")
  const request = {
    id: "per_deny_retry",
    sessionID: root.id,
    action: "shell",
    resources: ["git status"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-status" },
  } satisfies PermissionRequest
  const { setup, replies, prompts } = await open({
    sessions: [root],
    messages: { [root.id]: running(root.id, {
      id: "call-status", name: "shell", input: { command: "git status", description: "Check git status" },
    }) },
    request,
    failReplies: 1,
  })
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("Check git status?") && !value.includes("△"))
  const lines = frame.split("\n")
  const row = lines.findIndex((line) => line.includes("Answer above"))
  expect(row).toBeGreaterThanOrEqual(0)
  await setup.mockMouse.click(lines[row]!.indexOf("Answer above") + 1, row)
  await setup.mockInput.typeText("Wait for my next instruction.")
  setup.mockInput.pressEnter()
  // The reply fails: the draft must stay as typed, with the failure said out loud, not clear and forget.
  const failure = await setup.waitForFrame((value) => value.includes("UnexpectedStatus"))
  expect(failure).toContain("Wait for my next instruction.")
  expect(replies).toEqual([])
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(replies).toEqual([{ id: request.id, decision: "reject", message: "Wait for my next instruction." }])
  expect(prompts).toEqual([])
}, 20_000)

test("in the full prompt the always key selects the scope first and Enter confirms it", async () => {
  const root = session("ses_inline_always_confirm")
  const request = {
    id: "per_always_confirm",
    sessionID: root.id,
    action: "edit",
    resources: ["src/retry.ts"],
    save: ["src/retry.ts"],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-edit" },
  } satisfies PermissionRequest
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: running(root.id, { id: "call-edit", name: "edit", input: { filePath: "src/retry.ts" } }) },
    request,
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△"))
  // The scope "Always allow" saves only shows once it is the selected option, so `a` must not answer blind.
  setup.mockInput.pressKey("a")
  const scope = await setup.waitForFrame((frame) => frame.includes("This will always allow the following patterns"))
  expect(scope).toContain("- src/retry.ts")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(replies).toEqual([])
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "always" }])
}, 20_000)

test("a card too tall for the viewport keeps the full prompt, since its answers would be clipped", async () => {
  const root = session("ses_inline_tall")
  const files = Array.from({ length: 18 }, (_, index) => `src/file-${index}.ts`)
  const request = {
    id: "per_tall",
    sessionID: root.id,
    action: "shell",
    resources: ["tar -czf backup.tgz src", ...files],
    source: { type: "tool", messageID: `${root.id}-assistant`, id: "call-tar" },
  } satisfies PermissionRequest
  const { setup, replies } = await open({
    sessions: [root],
    messages: {
      [root.id]: running(root.id, {
        id: "call-tar",
        name: "shell",
        input: { command: "tar -czf backup.tgz src", description: "Archive the sources" },
      }),
    },
    request,
    height: 24,
  })
  await using _ = setup
  // The card is taller than the viewport: clipped answers must not respond, so the full prompt takes over.
  await setup.waitForFrame((frame) => frame.includes("△"))
  setup.mockInput.pressKey("y")
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "once" }])
}, 20_000)
