import { expect, test } from "bun:test"
import { tabProjectDirectory } from "./project-sessions"

const server = "local\nhttp://localhost:4096"
const chatFolder = "/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e"

test("a Chat chat's own folder is not a project directory", () => {
  const session = { id: "ses_chat", location: { directory: chatFolder }, agent: "chat" }
  const ctx = {
    data: {
      session: { get: () => session },
      location: { info: () => ({ project: { canonical: chatFolder } }) },
    },
    projects: {
      forSession: () => ({ id: "prj_chat", worktree: chatFolder }),
      forDirectory: () => undefined,
    },
  }
  const tab = { type: "session" as const, server, sessionId: "ses_chat" }

  expect(tabProjectDirectory(ctx as never, tab as never)).toBeUndefined()
})

test("a project's session still remembers its project", () => {
  const session = { id: "ses_code", location: { directory: "/work/packages/app" }, agent: "build" }
  const ctx = {
    data: {
      session: { get: () => session },
      location: { info: () => ({ project: { canonical: "/work" } }) },
    },
    projects: {
      forSession: () => ({ id: "prj_work", worktree: "/work" }),
      forDirectory: () => undefined,
    },
  }
  const tab = { type: "session" as const, server, sessionId: "ses_code" }

  expect(tabProjectDirectory(ctx as never, tab as never)).toBe("/work")
})
