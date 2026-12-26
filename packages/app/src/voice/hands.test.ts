import { describe, expect, test } from "bun:test"
import type { FormInfo, SessionFormReplyInput, SessionInboxInfo, SessionInfo } from "@openrho/client/promise"
import { houseTools } from "./spec"
import { VoiceTools } from "./tools"

const chat = (id: string, updated: number, extra: Partial<SessionInfo> = {}) =>
  // SAFETY: the hands read only these fields of a chat.
  ({
    id,
    title: id,
    agent: "build",
    location: { directory: "/code/site" },
    time: { created: 1, updated },
    ...extra,
  }) as SessionInfo

const question = (id: string, sessionID: string, extra: Partial<FormInfo> = {}) =>
  // SAFETY: the hands read only these fields of a form.
  ({
    id,
    sessionID,
    title: "Questions",
    metadata: { kind: "question" },
    fields: [{ key: "q0", type: "string", title: "Quote", description: "Which quote?" }],
    ...extra,
  }) as FormInfo

function setup(
  input: {
    chats?: SessionInfo[]
    active?: string[]
    forms?: Record<string, FormInfo[]>
    permissions?: Record<string, { id: string; action: string; resources: string[] }[]>
    queued?: SessionInboxInfo[]
    unreadable?: boolean
  } = {},
) {
  const chats = input.chats ?? [chat("ses_here", 1)]
  const replies: SessionFormReplyInput[] = []
  const opened: string[] = []
  const prompts: { sessionID: string; text: string }[] = []
  const calls = { replies, opened, prompts }

  // SAFETY: the hands call nothing on the context but what stands here.
  const ctx = {
    sdk: {
      api: {
        session: {
          get: async (request: { sessionID: string }) => {
            const found = chats.find((item) => item.id === request.sessionID)

            if (!found) throw new Error("not found")

            return found
          },
          list: async (request: { parentID?: null; limit?: number }) => ({
            data: chats
              .filter((item) => request.parentID !== null || !item.parentID)
              .toSorted((a, b) => b.time.updated - a.time.updated)
              .slice(0, request.limit),
            cursor: {},
          }),
          active: async () => Object.fromEntries((input.active ?? []).map((id) => [id, { type: "running" }])),
          form: {
            list: async (request: { sessionID: string }) => input.forms?.[request.sessionID] ?? [],
            reply: async (request: SessionFormReplyInput) => void replies.push(request),
          },
          inbox: { list: async () => input.queued ?? [] },
        },
        permission: {
          list: async (request: { sessionID: string }) => {
            if (input.unreadable) throw new Error("offline")

            return input.permissions?.[request.sessionID] ?? []
          },
        },
        message: { list: async () => ({ data: [], cursor: {} }) },
        project: {
          list: async () => [
            { canonical: "/code/old", sandboxes: [], time: { created: 1, updated: 2 } },
            { canonical: "/code/site", name: "Shop", sandboxes: ["/code/site-wt"], time: { created: 1, updated: 9 } },
          ],
        },
      },
    },
    data: {
      session: {
        prompt: async (request: { sessionID: string; text: string }) => void prompts.push(request),
        create: () => {
          chats.push(chat("ses_new", 99))

          return { id: "ses_new", request: Promise.resolve() }
        },
      },
    },
  } as never

  const tools = new VoiceTools(ctx, {
    open: async (session) => void calls.opened.push(session.id),
    tabs: () => [],
    // The person taps yes here; what waits for that tap is proved in tools.test.ts.
    allow: async () => true,
  })

  const request = { id: "delegation", sessionID: "ses_here", transcript: [] }
  let count = 0

  const run = async (name: string, args: Record<string, string | { q0: string }> = {}) =>
    JSON.parse(
      await tools.run(
        { call_id: `call_${count++}`, name, arguments: JSON.stringify(args) },
        request,
        new AbortController().signal,
      ),
    )

  return { calls, run }
}

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

describe("sorting the chats", () => {
  const chats = [
    chat("ses_here", 1),
    chat("ses_new", 9, { location: { directory: "/code/site" }, agent: "plan" }),
    chat("ses_waits", 3, { location: { directory: "/code/app" } }),
    chat("ses_runs", 5, { location: { directory: "/code/app" } }),
    chat("ses_sub", 4, { parentID: "ses_waits" }),
  ]

  test("what needs the person first, then what runs; a subagent's question counts for its chat", async () => {
    const hands = setup({ chats, active: ["ses_runs", "ses_sub"], forms: { ses_sub: [question("frm_1", "ses_sub")] } })
    const rows = await hands.run("list_sessions", { sort: "needs_me" })

    expect(ids(rows)).toEqual(["ses_waits", "ses_runs", "ses_new", "ses_here"])
    expect(rows.map((row: { needs_input: boolean }) => row.needs_input)).toEqual([true, false, false, false])
    expect(rows[1].running).toBe(true)
  })

  test("a chat that could not be asked about is unknown, never fine", async () => {
    const rows = await setup({ chats, active: ["ses_runs"], unreadable: true }).run("list_sessions")

    expect(rows.find((row: { id: string }) => row.id === "ses_runs").needs_input).toBe("unknown")
  })

  test("by project and by agent keep each together, newest inside", async () => {
    const hands = setup({ chats })

    expect(ids(await hands.run("list_sessions", { sort: "project" }))).toEqual([
      "ses_runs",
      "ses_waits",
      "ses_new",
      "ses_here",
    ])
    expect(ids(await hands.run("list_sessions", { sort: "agent" }))).toEqual([
      "ses_runs",
      "ses_waits",
      "ses_here",
      "ses_new",
    ])
  })
})

describe("starting a chat", () => {
  test("list_projects names the folders, the one worked in last first", async () => {
    expect(await setup().run("list_projects")).toEqual([
      { name: "Shop", directory: "/code/site", worktrees: ["/code/site-wt"] },
      { name: "old", directory: "/code/old" },
    ])
  })

  test("a new chat opens and says its folder and computer", async () => {
    const hands = setup()

    expect(await hands.run("create_session", { directory: "/code/site" })).toEqual({
      session_id: "ses_new",
      folder: "/code/site",
      computer: "this computer",
      opened: true,
    })
    expect(hands.calls.opened).toEqual(["ses_new"])
  })
})

describe("what a chat waits for", () => {
  const waiting = {
    forms: {
      ses_here: [
        question("frm_ask", "ses_here"),
        question("frm_use", "ses_here", { title: "Use Gmail in this chat?" }),
        question("frm_app", "ses_here", { title: "Connect Slack", metadata: { kind: "connect-app" } }),
      ],
    },
    permissions: { ses_here: [{ id: "per_1", action: "shell", resources: ["rm -rf build"] }] },
  }

  test("list_requests says what is asked and which of it a voice may answer", async () => {
    const found = await setup(waiting).run("list_requests")

    expect(found.questions).toEqual([
      { form_id: "frm_ask", fields: [{ key: "q0", title: "Quote", asks: "Which quote?", type: "string" }] },
    ])
    expect(found.on_screen_only).toEqual(["Use Gmail in this chat?", "Connect Slack", "shell: rm -rf build"])
  })

  test("a question for a password or a key is answered on the screen, not by voice", async () => {
    const fields = [{ key: "q0", type: "string", title: "Key", description: "What is your OpenAI API key?" }] as const
    const hands = setup({ forms: { ses_here: [question("frm_key", "ses_here", { fields: [...fields] })] } })
    const found = await hands.run("list_requests")

    expect(found.questions).toEqual([])
    expect(found.on_screen_only).toEqual(["Questions"])
    expect((await hands.run("answer_question", { form_id: "frm_key", answers: { q0: "1234" } })).error).toContain(
      "on screen",
    )
    expect(hands.calls.replies).toEqual([])
  })

  test("a subagent's question is the chat's too, and the answer goes to who asked", async () => {
    const hands = setup({
      chats: [chat("ses_here", 1), chat("ses_sub", 2, { parentID: "ses_here" })],
      active: ["ses_sub"],
      forms: { ses_sub: [question("frm_sub", "ses_sub")] },
    })

    expect((await hands.run("list_requests")).questions[0].form_id).toBe("frm_sub")
    await hands.run("answer_question", { form_id: "frm_sub", answers: { q0: "yes" } })
    expect(hands.calls.replies).toEqual([{ sessionID: "ses_sub", formID: "frm_sub", answer: { q0: "yes" } }])
  })

  test("answers the agent's own question", async () => {
    const hands = setup(waiting)
    const said = await hands.run("answer_question", { form_id: "frm_ask", answers: { q0: "the cheaper one" } })

    expect(said).toEqual({ answered: "frm_ask", session: "ses_here" })
    expect(hands.calls.replies).toEqual([
      { sessionID: "ses_here", formID: "frm_ask", answer: { q0: "the cheaper one" } },
    ])
  })

  test("never gives a grant by voice, nor answers what is not waiting", async () => {
    const hands = setup(waiting)

    for (const form_id of ["frm_use", "frm_app", "per_1", "frm_gone"])
      expect((await hands.run("answer_question", { form_id, answers: { q0: "yes" } })).error).toContain(
        "Nothing was answered",
      )

    expect(hands.calls.replies).toEqual([])
  })

  test("list_queued reads what waits in a chat", async () => {
    const hands = setup({
      // SAFETY: list_queued reads only these fields of a waiting message.
      queued: [
        { id: "msg_1", type: "user", delivery: "queue", payload: { text: "then the tests" } } as SessionInboxInfo,
      ],
    })

    expect(await hands.run("list_queued")).toEqual([{ message_id: "msg_1", delivery: "queue", text: "then the tests" }])
  })

  test("a message sent to a chat that asks something says it waits behind that", async () => {
    const hands = setup(waiting)
    const said = await hands.run("send_message", { text: "use the cheaper quote" })

    expect(hands.calls.prompts).toHaveLength(1)
    expect(said.waits_behind).toContain("list_requests")
  })
})

describe("looking at a window", () => {
  test("the small models get it too, and only where a window can be picked and seen", () => {
    const names = (mode: "full" | "small", window: boolean) => houseTools(mode, [], window).map((tool) => tool.name)

    expect(names("small", true)).toContain("look_at_window")
    expect(names("full", true)).toContain("look_at_window")
    expect(names("full", false)).not.toContain("look_at_window")
    expect(houseTools("none", [], true)).toEqual([])
  })
})

test("a question that asks for a key or a password is never answered by voice", async () => {
  const forms = [
    question("frm_key", "ses_here", {
      fields: [{ key: "q0", type: "string", title: "OpenAI", description: "Paste your OpenAI API key." }],
    } as Partial<FormInfo>),
    question("frm_password", "ses_here", {
      fields: [{ key: "q0", type: "string", title: "Password" }],
    } as Partial<FormInfo>),
    question("frm_quote", "ses_here"),
  ]
  const hands = setup({ forms: { ses_here: forms } })
  const listed = await hands.run("list_requests")

  expect(listed.questions.map((item: { form_id: string }) => item.form_id)).toEqual(["frm_quote"])
  expect(listed.on_screen_only).toEqual(["Questions", "Questions"])
  expect(await hands.run("answer_question", { form_id: "frm_key", answers: { q0: "sk-test" } })).toHaveProperty("error")
  expect(hands.calls.replies).toEqual([])
})
