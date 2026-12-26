import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import type { DraftTab } from "@/shell/tabs/tabs"

type NewDraft = Omit<DraftTab, "type" | "draftID">

const drafted: Array<{ draft: NewDraft; prompt?: string }> = []

const talked: Array<string | undefined> = []

const current = await import("@/runtime/server/current")

const layout = await import("@/shell/state/layout")

const tabs = await import("@/shell/tabs/tabs")

const chatSide = await import("./chat-side")

mock.module("@/runtime/server/current", () => ({
  ...current,
  useServer: () => ({
    key: "local\nhttp://localhost:4096",
    ctx: { sync: { data: { path: { home: "/home/me", directory: "/home/me" } } } },
  }),
}))

mock.module("@/shell/state/layout", () => ({
  ...layout,
  useLayout: () => ({ home: { selection: () => ({}) } }),
}))

mock.module("@/shell/tabs/tabs", () => ({
  ...tabs,
  useTabs: () => ({
    lastTarget: () => undefined,
    newDraft: (draft: NewDraft, prompt?: string) => {
      drafted.push({ draft, prompt })

      return Promise.resolve(draft)
    },
  }),
}))

mock.module("./chat-side", () => ({
  ...chatSide,
  useChatSide: () => ({
    side: () => "chat",
    talkTo: (id: string | undefined) => void talked.push(id),
  }),
  newChatDraft: (side: string, server: NewDraft["server"], directory: string): NewDraft =>
    side === "chat" ? { server, directory, noFolder: true, chat: true } : { server, directory },
}))

const { useNewChat } = await import("./use-folder")

afterAll(() => {
  mock.module("@/runtime/server/current", () => current)
  mock.module("@/shell/state/layout", () => layout)
  mock.module("@/shell/tabs/tabs", () => tabs)
  mock.module("./chat-side", () => chatSide)
})

beforeEach(() => {
  drafted.length = 0
  talked.length = 0
})

test("a new chat from an agent's page keeps that agent on the Chat side", () => {
  const start = useNewChat(() => undefined)
  start({ agent: "duke" })

  expect(talked).toEqual(["duke"])
})

test("a new chat with Rho drops the agent last chosen", () => {
  const start = useNewChat(() => undefined)
  start({ agent: "build" })

  expect(talked).toEqual([undefined])
})
