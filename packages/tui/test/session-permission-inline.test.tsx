import { expect, test } from "bun:test"
import type { PermissionRequest, SessionInfo, SessionMessageInfo } from "@openrho/client"
import { createAppFixture } from "./fixture/app"
import { cardQuiet as quiet, pressTimes } from "./fixture/fixture"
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
  request?: PermissionRequest
  height?: number
  failReplies?: number
}) {
  const root = input.sessions[0]!
  let failuresLeft = input.failReplies ?? 0
  const replies: { id: string; decision: string; message?: string }[] = []
  const prompts: unknown[] = []
  const pending = input.request ? [input.request] : []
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
          return json({ data: pending.filter((request) => request.sessionID === item.id) })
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
        const answered = pending.find((item) => item.id === reply[1])
        if (answered) {
          pending.splice(pending.indexOf(answered), 1)
          setup.events.emit({
            id: `evt_replied_${answered.id}`,
            created: 2,
            type: "permission.replied",
            data: { sessionID: answered.sessionID, requestID: answered.id, reply: replies.at(-1)!.decision as "once" },
          })
        }
        return new Response(null, { status: 204 })
      }
    },
  })
  await setup.ready
  const ask = (request: PermissionRequest) => {
    pending.push(request)
    setup.events.emit({ id: `evt_${request.id}`, created: 1, type: "permission.asked", data: request })
  }
  return { setup, replies, prompts, ask }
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
  await quiet()
  await pressTimes(() => setup.mockInput.pressTab(), 2)
  setup.mockInput.pressEnter()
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
  await quiet()
  // Enter alone answers nothing: the message box has the keyboard until an arrow goes to the answers.
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(replies).toEqual([])
  await pressTimes(() => setup.mockInput.pressTab(), 3)
  setup.mockInput.pressEnter()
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
  await quiet()
  await pressTimes(() => setup.mockInput.pressTab(), 4)
  setup.mockInput.pressEnter()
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
  expect(frame).toContain("Answer above")
  await quiet()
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
  expect(frame).toContain("Answer above")
  await quiet()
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

test("in the full prompt Always allow shows its scope before Enter confirms it", async () => {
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
  await quiet()
  // The scope "Always allow" saves shows once it is the selected option, so it is never answered blind.
  await pressTimes(() => setup.mockInput.pressTab(), 3)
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
  await quiet()
  await pressTimes(() => setup.mockInput.pressTab(), 2)
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: request.id, decision: "once" }])
}, 20_000)

// Typed words, pastes and held keys are never an answer. Each of these once deleted a folder.
const wipe = (sessionID: string, id = "per_wipe", call = "call-wipe") =>
  ({
    id,
    sessionID,
    action: "shell",
    resources: ["rm -rf ../old-photos"],
    metadata: { guard: { findings: [{ kind: "wipe", title: "delete old-photos", allows: "deleting old-photos" }] } },
    source: { type: "tool", messageID: `${sessionID}-assistant`, id: call },
  }) satisfies PermissionRequest
const wiping = (sessionID: string) =>
  running(sessionID, {
    id: "call-wipe",
    name: "shell",
    input: { command: "rm -rf ../old-photos", description: "Delete the old photos" },
  })
// An edit's card cannot answer, so its question takes the place of the message box.
const editing = (sessionID: string, id = "per_edit_full") =>
  ({
    id,
    sessionID,
    action: "edit",
    resources: ["src/retry.ts"],
    save: ["src/retry.ts"],
    source: { type: "tool", messageID: `${sessionID}-assistant`, id: "call-edit" },
  }) satisfies PermissionRequest
const cards = [
  { card: "the action card", request: wipe, shown: "Delete the old photos?" },
  { card: "the full prompt", request: editing, shown: "△" },
]

for (const { card, request, shown } of cards) {
  test.each(["ask me", "try sth", "yes please", "hello all"])(`${card}: typing "%s" answers nothing and stays`, async (text) => {
    const root = session("ses_typed")
    const { setup, replies, prompts } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
      request: request(root.id),
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes(shown))
    await quiet()
    await setup.mockInput.typeText(text)
    await setup.waitForVisualIdle({ quietFrames: 3 })
    expect(replies).toEqual([])
    // The Enter at the end of a typed sentence is no answer to the card either.
    if (card === "the full prompt") {
      setup.mockInput.pressEnter()
      await setup.waitForVisualIdle({ quietFrames: 3 })
      expect(replies).toEqual([])
      await quiet()
      setup.mockInput.pressEnter()
      await setup.waitFor(() => replies.length === 1)
      expect(replies[0]).toEqual({ id: "per_edit_full", decision: "reject" })
    }
    await setup.waitForFrame((frame) => frame.includes(text))
    expect(prompts).toEqual([])
  }, 20_000)

  test(`${card}: a sentence under way when it opens loses no letter and its Enter answers nothing`, async () => {
    const root = session("ses_midway")
    const { setup, replies, prompts, ask } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes("Running command"))
    await setup.mockInput.typeText("please use the ")
    ask(request(root.id))
    await setup.waitForFrame((frame) => frame.includes(shown))
    await setup.mockInput.typeText("big blue header")
    setup.mockInput.pressEnter()
    await setup.waitForVisualIdle({ quietFrames: 3 })
    expect(replies).toEqual([])
    expect(prompts).toEqual([])
    await quiet()
    if (card === "the action card") setup.mockInput.pressArrow("up")
    setup.mockInput.pressEnter()
    await setup.waitFor(() => replies.length === 1)
    expect(replies[0]?.decision).toBe("reject")
    expect(replies[0]?.message).toBeUndefined()
    await setup.waitForFrame((frame) => frame.includes("please use the big blue header") && !frame.includes(shown === "△" ? "△" : "to answer"))
    await setup.mockInput.typeText(" now")
    await setup.waitForFrame((frame) => frame.includes("please use the big blue header now"))
  }, 20_000)

  test(`${card}: a paste holding line ends answers nothing`, async () => {
    const root = session("ses_paste")
    const { setup, replies, prompts } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
      request: request(root.id),
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes(shown))
    await quiet()
    await setup.mockInput.pasteBracketedText("yes\ny\nalways\n")
    await setup.waitForVisualIdle({ quietFrames: 3 })
    expect(replies).toEqual([])
    // A terminal without paste marks sends the same as single keys.
    await setup.mockInput.typeText("yes")
    setup.mockInput.pressEnter()
    await setup.mockInput.typeText("a")
    setup.mockInput.pressEnter()
    await setup.waitForVisualIdle({ quietFrames: 3 })
    expect(replies.filter((reply) => reply.decision !== "reject")).toEqual([])
    expect(prompts).toEqual([])
  }, 20_000)

  test(`${card}: keys held down while it opens answer nothing, nor do arrows and Enter in its first half second`, async () => {
    const root = session("ses_held")
    const { setup, replies, ask } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes("Running command"))
    ask(request(root.id))
    await setup.waitForFrame((frame) => frame.includes(shown))
    setup.mockInput.pressArrow("up")
    setup.mockInput.pressArrow("right")
    setup.mockInput.pressEnter()
    for (let press = 0; press < 30; press++) {
      setup.mockInput.pressEnter()
      await Bun.sleep(30)
    }
    expect(replies).toEqual([])
  }, 20_000)

  test(`${card}: Tab goes to the answers, and typing on lets go of a chosen yes`, async () => {
    const root = session("ses_let_go")
    const { setup, replies } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
      request: request(root.id),
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes(shown))
    await quiet()
    await pressTimes(() => setup.mockInput.pressTab(), card === "the action card" ? 3 : 2)
    await setup.mockInput.typeText("wait")
    await quiet()
    if (card === "the action card") setup.mockInput.pressArrow("up")
    setup.mockInput.pressEnter()
    await setup.waitFor(() => replies.length === 1)
    expect(replies).toEqual([{ id: request(root.id).id, decision: "reject" }])
    await setup.waitForFrame((frame) => frame.includes("wait"))
  }, 20_000)

  test.each(["up", "down", "left", "right", "tab"] as const)(`${card}: one to six times %s and Enter`, async (key) => {
    const root = session("ses_arrows")
    const { setup, replies, ask } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes("Running command"))
    for (let times = 1; times <= 6; times++) {
      ask(request(root.id, `per_${times}`))
      await setup.waitForFrame((frame) => frame.includes(shown))
      await quiet()
      await pressTimes(() => (key === "tab" ? setup.mockInput.pressTab() : setup.mockInput.pressArrow(key)), times)
      setup.mockInput.pressEnter()
      await setup.waitForVisualIdle({ quietFrames: 3 })
      // The action card is not entered by Down, which is for the text; the full prompt starts on No.
      const stops = ["reject", "", "once", "always"]
      const steps = card === "the action card" ? times - 1 : times
      const expected =
        key === "tab" ? stops[Math.min(steps, 3)] : card === "the action card" && key === "down" ? "" : "reject"
      expect(replies.filter((reply) => reply.id === `per_${times}`).map((reply) => reply.decision)).toEqual(
        expected ? [expected] : [],
      )
      if (!expected) {
        await quiet()
        setup.mockInput.pressArrow("up")
        await Bun.sleep(170)
        setup.mockInput.pressEnter()
        await setup.waitFor(() => replies.at(-1)?.id === `per_${times}`)
        expect(replies.at(-1)?.decision).toBe("reject")
      }
      await setup.waitForFrame((frame) => !frame.includes(shown))
    }
  }, 30_000)

  test(`${card}: No is chosen first, and again on the next question`, async () => {
    const root = session("ses_next")
    const { setup, replies, ask } = await open({
      sessions: [root],
      messages: { [root.id]: wiping(root.id) },
      request: request(root.id, "per_first"),
    })
    await using _ = setup
    await setup.waitForFrame((frame) => frame.includes(shown))
    await quiet()
    await pressTimes(() => setup.mockInput.pressTab(), card === "the action card" ? 3 : 2)
    setup.mockInput.pressEnter()
    await setup.waitFor(() => replies.length === 1)
    expect(replies[0]).toEqual({ id: "per_first", decision: "once" })
    ask(request(root.id, "per_second"))
    await setup.waitForFrame((frame) => frame.includes(shown))
    setup.mockInput.pressEnter()
    await setup.waitForVisualIdle({ quietFrames: 3 })
    expect(replies).toHaveLength(1)
    await quiet()
    if (card === "the action card") setup.mockInput.pressArrow("up")
    setup.mockInput.pressEnter()
    await setup.waitFor(() => replies.length === 2)
    expect(replies[1]).toEqual({ id: "per_second", decision: "reject" })
  }, 20_000)
}

test("a letter typed on the answers leaves them and goes on in the message where the caret was", async () => {
  const root = session("ses_leave")
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: wiping(root.id) },
    request: wipe(root.id),
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Delete the old photos?"))
  await setup.mockInput.typeText("keep them")
  for (let step = 0; step < 4; step++) setup.mockInput.pressArrow("left")
  await quiet()
  await pressTimes(() => setup.mockInput.pressTab(), 3)
  await setup.waitForFrame((frame) => frame.includes("enter answers"))
  await setup.mockInput.typeText("all")
  await setup.waitForFrame((frame) => frame.includes("keep allthem") && frame.includes("to answer"))
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: "per_wipe", decision: "reject", message: "keep allthem" }])
}, 20_000)

test("a permission that waits stands before a question, which comes after it", async () => {
  const root = session("ses_both")
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: wiping(root.id) },
    request: editing(root.id),
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△"))
  setup.events.emit({
    id: "evt_question",
    created: 2,
    type: "form.created",
    location: { directory },
    data: {
      form: {
        id: "frm_question",
        sessionID: root.id,
        title: "Questions",
        fields: [{ key: "photos", type: "boolean", title: "Keep the photos?" }],
      },
    },
  })
  await quiet()
  expect(setup.captureCharFrame()).toContain("△")
  expect(setup.captureCharFrame()).not.toContain("Keep the photos?")
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies[0]?.decision).toBe("reject")
  await setup.waitForFrame((frame) => frame.includes("Keep the photos?"))
}, 20_000)

test("Tab held down does not run through the answers", async () => {
  const root = session("ses_held_arrow")
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: wiping(root.id) },
    request: editing(root.id),
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("△"))
  for (const repeat of [33, 90, 110]) {
    await quiet()
    setup.mockInput.pressTab()
    await Bun.sleep(400)
    for (let press = 0; press < 10; press++) {
      setup.mockInput.pressTab()
      await Bun.sleep(repeat)
    }
  }
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies[0]?.decision).toBe("reject")
}, 20_000)

test("the answer drawn as chosen in the action card is the one Enter gives", async () => {
  const root = session("ses_drawn")
  const { setup, replies } = await open({
    sessions: [root],
    messages: { [root.id]: wiping(root.id) },
    request: wipe(root.id),
  })
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Delete the old photos?"))
  const chosen = () => {
    const spans = setup.captureSpans().lines.flatMap((line) => line.spans)
    const labels = ["Yes, once", "Yes, in this chat", "No"]
    const fills = labels.map((label) => String(spans.find((span) => span.text.trim() === label)?.bg.toInts()))
    return labels.find((_, index) => fills.filter((fill) => fill === fills[index]).length === 1)
  }
  await quiet()
  expect(chosen()).toBeUndefined()
  setup.mockInput.pressArrow("up")
  await setup.waitFor(() => chosen() === "No")
  await Bun.sleep(170)
  setup.mockInput.pressTab()
  await setup.waitFor(() => chosen() === undefined)
  await Bun.sleep(170)
  await pressTimes(() => setup.mockInput.pressTab(), 2)
  await setup.waitFor(() => chosen() === "Yes, in this chat")
  // An arrow goes back to No.
  setup.mockInput.pressArrow("right")
  await setup.waitFor(() => chosen() === "No")
  await setup.mockInput.typeText("no")
  await setup.waitFor(() => chosen() === undefined)
  await quiet()
  setup.mockInput.pressTab()
  await setup.waitFor(() => chosen() === "No")
  setup.mockInput.pressEnter()
  await setup.waitFor(() => replies.length === 1)
  expect(replies).toEqual([{ id: "per_wipe", decision: "reject" }])
}, 20_000)

test("the action card of a dangerous step names every answer it takes, and none by a letter", async () => {
  const root = session("ses_named")
  const { setup } = await open({
    sessions: [root],
    messages: { [root.id]: wiping(root.id) },
    request: wipe(root.id),
  })
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("Delete the old photos?"))
  expect(frame).toContain("Yes, once")
  expect(frame).toContain("Yes, in this chat covers deleting old-photos.")
  expect(frame).not.toContain("Always")
  expect(frame).not.toMatch(/Yes, once y|No n/)
}, 20_000)
