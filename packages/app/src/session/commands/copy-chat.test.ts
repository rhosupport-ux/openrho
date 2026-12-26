import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openrho/client/promise"
import type { ServerApi, ServerRequestOptions } from "@/runtime/server/api"
import { formatHandoff } from "@/voice/handoff"
import {
  copySessionChat,
  fetchSessionChatMarkdown,
  sessionChatMarkdown,
  type SessionChatCopyOutcome,
} from "./copy-chat"

/* oxlint-disable anti-slop/require-safety-comment-for-type-assertion, anti-slop/no-chained-type-assertions, anti-slop/no-object-parameters -- partial fixtures stand in for API records the copy reads text out of */

const message = (fields: object) => fields as unknown as SessionMessageInfo

const labels = {
  you: "You",
  agent: (id: string) => (id === "build" ? "Rho" : id),
  attachment: (name: string) => `Attached file: ${name}`,
  from: (name: string) => `From the chat “${name}”`,
}

const toolCall = { type: "tool", id: "tool_1", name: "bash", state: { status: "completed", input: {}, content: [] } }

const fileComment = {
  type: "file",
  path: "/Users/alice/secret-project/src/app.ts",
  selection: { startLine: 3, startChar: 0, endLine: 3, endChar: 0 },
  comment: "Keep this",
}

// What the chat shows as a card for a file the person attached by path: the name, never the path.
const fileReference = { name: "notes.md", mime: "text/markdown", path: "/home/me/notes.md" }

// Stored files keep their bytes in a blob and read back as refs; a path attachment keeps its file URI as its source.
const fileReferenceFile = {
  uri: "media:def",
  mime: "text/markdown",
  source: { type: "uri", uri: "file:///home/me/notes.md" },
  name: "notes.md",
}

// A pasted screenshot, stored with its bytes on the server: the chat shows an image card named after the file.
const screenshot = { uri: "media:abc", mime: "image/png", source: { type: "inline" }, name: "shot.png" }

const quoteComment = { type: "quote", text: "Earlier answer", comment: "Is this still true?" }

const noteComment = {
  type: "note",
  origin: "browser",
  label: "Save button",
  icon: "select-element",
  subject: 'the "Save" button',
  comment: "Rename this",
}

describe("sessionChatMarkdown", () => {
  test("heads each turn with who spoke, and keeps only what they said", () => {
    const messages = [
      message({ id: "msg_1", type: "user", text: "Good morning. Your table for two is ready at seven thirty." }),
      message({
        id: "msg_2",
        type: "assistant",
        agent: "build",
        content: [
          { type: "reasoning", text: "The note was written already." },
          toolCall,
          { type: "text", text: "Done. The notes are in knox.md." },
        ],
      }),
      message({ id: "msg_3", type: "user", text: "Perfect" }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe(
      [
        "**You**",
        "",
        "Good morning. Your table for two is ready at seven thirty.",
        "",
        "**Rho**",
        "",
        "Done. The notes are in knox.md.",
        "",
        "**You**",
        "",
        "Perfect",
      ].join("\n"),
    )
  })

  test("a chat with no words gives nothing", async () => {
    const api = {
      session: { get: async () => ({ id: "ses_1" }) },
      message: { list: async () => ({ data: [], cursor: {} }) },
    } as unknown as Pick<ServerApi, "session" | "message">

    expect(await fetchSessionChatMarkdown({ sessionID: "ses_1", api, labels })).toBeUndefined()
  })

  test("copies what the chat shows, never what was written around it for the model", () => {
    const spoken = formatHandoff({
      instruction: "Book the table",
      transcript: ["user: and do not tell Sam"],
      full: true,
    })

    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "Look at this\n\nAttached file: `/home/me/shot.png`",
        metadata: { displayText: "Look at this", comments: [] },
      }),
      message({ id: "msg_2", type: "user", text: spoken }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe("**You**\n\nLook at this\n\n**You**\n\nBook the table")
  })

  test("leaves out system text, a tool-only answer and the thinking around an answer", () => {
    const messages = [
      message({ id: "msg_1", type: "system", text: "You are Rho." }),
      message({ id: "msg_2", type: "synthetic", text: "Continue" }),
      message({ id: "msg_3", type: "user", text: "Fix the tests" }),
      message({ id: "msg_4", type: "assistant", agent: "build", content: [toolCall] }),
      message({
        id: "msg_5",
        type: "assistant",
        agent: "build",
        content: [
          { type: "reasoning", text: "hidden thought" },
          { type: "text", text: "All green." },
        ],
      }),
      message({ id: "msg_6", type: "shell", command: "bun test", status: "exited" }),
    ]

    const text = sessionChatMarkdown(messages, labels)

    expect(text).toBe("**You**\n\nFix the tests\n\n**Rho**\n\nAll green.")
    expect(text).not.toContain("bash")
    expect(text).not.toContain("hidden thought")
    expect(text).not.toContain("You are Rho")
  })

  test("names the agent that answered each turn", () => {
    const messages = [
      message({ id: "msg_1", type: "user", text: "Take over" }),
      message({ id: "msg_2", type: "assistant", agent: "claude-code", content: [{ type: "text", text: "On it." }] }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe("**You**\n\nTake over\n\n**claude-code**\n\nOn it.")
  })

  test("names the chat a letter came from, as the chat shows it", () => {
    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "The invoice total is 42.",
        metadata: { "openrho/from": { sessionID: "ses_sender", title: "Fix the invoice total" } },
      }),
      message({ id: "msg_2", type: "assistant", agent: "build", content: [{ type: "text", text: "Noted." }] }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe(
      "**From the chat “Fix the invoice total”**\n\nThe invoice total is 42.\n\n**Rho**\n\nNoted.",
    )
  })

  test("keeps the comments the chat shows, even when the person typed nothing", () => {
    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "The user made the following comment regarding line 3 of /Users/alice/secret-project/src/app.ts: Keep this",
        metadata: { displayText: "", comments: [fileComment] },
      }),
      message({
        id: "msg_2",
        type: "user",
        text: "> Earlier answer\n\nIs this still true?",
        metadata: { displayText: "", comments: [quoteComment] },
      }),
      message({
        id: "msg_3",
        type: "user",
        text: 'The user made the following comment regarding the "Save" button: Rename this',
        metadata: { displayText: "", comments: [noteComment] },
      }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe(
      [
        "**You**",
        "",
        "> `app.ts:3`",
        "",
        "Keep this",
        "",
        "**You**",
        "",
        "> Earlier answer",
        "",
        "Is this still true?",
        "",
        "**You**",
        "",
        "> Save button",
        "",
        "Rename this",
      ].join("\n"),
    )
  })

  test("keeps a file comment beside the person's own words", () => {
    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "Please fix\n\nThe user made the following comment regarding line 3 of /Users/alice/secret-project/src/app.ts: Keep this",
        metadata: { displayText: "Please fix", comments: [fileComment] },
      }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe("**You**\n\nPlease fix\n\n> `app.ts:3`\n\nKeep this")
  })

  test("heads an answer's steps once, the way the chat shows one turn", () => {
    const messages = [
      message({ id: "msg_1", type: "user", text: "Fix the tests" }),
      message({ id: "msg_2", type: "assistant", agent: "build", content: [{ type: "text", text: "Looking." }] }),
      message({ id: "msg_3", type: "assistant", agent: "build", content: [toolCall] }),
      message({ id: "msg_4", type: "assistant", agent: "build", content: [{ type: "text", text: "All green." }] }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe("**You**\n\nFix the tests\n\n**Rho**\n\nLooking.\n\nAll green.")
  })

  test("keeps the turns apart across a shell, the way the chat starts a new one there", () => {
    const messages = [
      message({ id: "msg_1", type: "user", text: "Fix it" }),
      message({ id: "msg_2", type: "assistant", agent: "build", content: [{ type: "text", text: "Looking." }] }),
      message({ id: "msg_3", type: "shell", command: "bun test", status: "exited" }),
      message({ id: "msg_4", type: "assistant", agent: "build", content: [{ type: "text", text: "All green." }] }),
    ]

    expect(sessionChatMarkdown(messages, labels)).toBe(
      "**You**\n\nFix it\n\n**Rho**\n\nLooking.\n\n**Rho**\n\nAll green.",
    )
  })

  test("names the file the person attached, without its path", () => {
    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "Look at this\n\nAttached file: `/home/me/notes.md`",
        metadata: { displayText: "Look at this", comments: [], attachments: [fileReference] },
        files: [fileReferenceFile],
      }),
    ]

    const text = sessionChatMarkdown(messages, labels)

    expect(text).toBe("**You**\n\nLook at this\n\nAttached file: notes.md")
    expect(text).not.toContain("/home/me")
  })

  test("names the screenshot the person pasted, before the answer", () => {
    const messages = [
      message({
        id: "msg_1",
        type: "user",
        text: "Look at this\n\nAttached file: `/home/me/shot.png`",
        metadata: { displayText: "Look at this", comments: [] },
        files: [screenshot],
      }),
      message({ id: "msg_2", type: "assistant", agent: "build", content: [{ type: "text", text: "A cat." }] }),
    ]

    const text = sessionChatMarkdown(messages, labels)

    expect(text).toBe("**You**\n\nLook at this\n\nAttached file: shot.png\n\n**Rho**\n\nA cat.")
    expect(text).not.toContain("/home/me")
  })
})

describe("fetchSessionChatMarkdown", () => {
  test("copies only what the chat shows after a staged rewind", async () => {
    const api = {
      // The staged revert starts at msg_2: the chat hides msg_2 and everything after it.
      session: { get: async () => ({ id: "ses_1", revert: { messageID: "msg_2" } }) },
      message: {
        list: async () => ({
          data: [
            message({ id: "msg_1", type: "user", text: "Keep me" }),
            message({ id: "msg_2", type: "user", text: "Rewound away" }),
            message({ id: "msg_3", type: "assistant", agent: "build", content: [{ type: "text", text: "Also gone" }] }),
          ],
          cursor: {},
        }),
      },
    } as unknown as Pick<ServerApi, "session" | "message">

    expect(await fetchSessionChatMarkdown({ sessionID: "ses_1", api, labels })).toBe("**You**\n\nKeep me")
  })

  test("an image-only prompt is content, not an empty chat", async () => {
    const api = {
      session: { get: async () => ({ id: "ses_1" }) },
      message: {
        list: async () => ({
          data: [
            message({
              id: "msg_1",
              type: "user",
              text: "Attached file: `/home/me/shot.png`",
              metadata: { displayText: "", comments: [] },
              files: [screenshot],
            }),
          ],
          cursor: {},
        }),
      },
    } as unknown as Pick<ServerApi, "session" | "message">

    expect(await fetchSessionChatMarkdown({ sessionID: "ses_1", api, labels })).toBe(
      "**You**\n\nAttached file: shot.png",
    )
  })

  test("reads the chat without asking the server for every image and file inline", async () => {
    const calls: ServerRequestOptions[] = []

    const api = {
      session: { get: async () => ({ id: "ses_1" }) },
      message: {
        list: async (_input: { cursor?: string }, options: ServerRequestOptions) => {
          calls.push(options)

          return { data: [message({ id: "msg_1", type: "user", text: "Hello" })], cursor: {} }
        },
      },
    } as unknown as Pick<ServerApi, "session" | "message">

    expect(await fetchSessionChatMarkdown({ sessionID: "ses_1", api, labels })).toBe("**You**\n\nHello")
    expect(calls).toEqual([{ signal: expect.any(AbortSignal) }])
  })
})

describe("copySessionChat", () => {
  const chatApi = (data: SessionMessageInfo[]) =>
    ({
      session: { get: async () => ({ id: "ses_1" }) },
      message: { list: async () => ({ data, cursor: {} }) },
    }) as unknown as Pick<ServerApi, "session" | "message">

  const run = async (api: Pick<ServerApi, "session" | "message"> | undefined) => {
    const written: string[] = []
    const outcomes: SessionChatCopyOutcome[] = []

    await copySessionChat({
      api,
      sessionID: "ses_1",
      labels,
      write: async (text) => void written.push(text),
      notify: (outcome) => outcomes.push(outcome),
    })

    return { written, outcomes }
  }

  test("an empty chat says there is nothing to copy and leaves the clipboard alone", async () => {
    expect(await run(chatApi([]))).toEqual({ written: [], outcomes: [{ type: "empty" }] })
  })

  test("copies an image-only prompt instead of calling the chat empty", async () => {
    const result = await run(
      chatApi([
        message({
          id: "msg_1",
          type: "user",
          text: "Attached file: `/home/me/shot.png`",
          metadata: { displayText: "", comments: [] },
          files: [screenshot],
        }),
      ]),
    )

    expect(result.written).toEqual(["**You**\n\nAttached file: shot.png"])
    expect(result.outcomes).toEqual([{ type: "copied" }])
  })

  test("keeps the reason a copy failed", async () => {
    const outcomes: SessionChatCopyOutcome[] = []

    await copySessionChat({
      api: chatApi([message({ id: "msg_1", type: "user", text: "Hello" })]),
      sessionID: "ses_1",
      labels,
      write: async () => {
        throw new Error("Couldn't copy to the clipboard")
      },
      notify: (outcome) => outcomes.push(outcome),
    })

    expect(outcomes).toEqual([{ type: "failed", message: "Couldn't copy to the clipboard" }])
  })

  test("fails when the server is not connected, writing nothing", async () => {
    expect(await run(undefined)).toEqual({ written: [], outcomes: [{ type: "failed" }] })
  })
})
