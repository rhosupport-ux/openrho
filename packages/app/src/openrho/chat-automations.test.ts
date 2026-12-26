import { expect, test } from "bun:test"
import type { AutomationInfo, SessionInfo } from "@openrho/client/promise"
import { canMove, moveOut, needsChat } from "./chat-automations"

const row = (input: Partial<AutomationInfo> = {}): AutomationInfo => ({
  id: "aut_shop",
  name: "Check the shop",
  projectID: "prj_shop",
  directory: "/shop",
  trigger: { type: "every", every: "1h" },
  tz: "America/Phoenix",
  action: { type: "prompt", prompt: "Look at the shop", to: { session: "ses_old" } },
  status: "active",
  runCount: 4,
  time: { created: 1, updated: 1 },
  ...input,
})

const chat = { id: "ses_old", agent: "build", model: { providerID: "p", id: "m" } } as SessionInfo

type Kept = { now: { mode: "ask" | "big" | "go"; until?: number }; from: "chat" | "everything" }

function door(input: { kept?: Kept; fail?: "choice" | "automation" } = {}) {
  const did: unknown[] = []

  const api = {
    guard: {
      chat: async () => input.kept ?? { now: { mode: "go" }, from: "everything", chosen: true },
      chooseChat: async (choice: unknown) => {
        if (input.fail === "choice") throw new Error("no")
        did.push(["choice", choice])
      },
    },
    session: {
      create: async (made: unknown) => (did.push(["chat", made]), { id: "ses_own" }),
      remove: async (gone: unknown) => void did.push(["chat gone", gone]),
    },
    experimental: {
      automation: {
        create: async (made: unknown) => {
          if (input.fail === "automation") throw new Error("no")
          did.push(["automation", made])

          return { id: "aut_new" }
        },
        pause: async (input: unknown) => void did.push(["pause", input]),
        delete: async (input: unknown) => void did.push(["automation gone", input]),
      },
    },
  }

  return { did, api: api as unknown as Parameters<typeof moveOut>[0] }
}

test("an automation needs the chat it writes into and the chat that made it, while it has a run to come", () => {
  expect(needsChat(row(), "ses_old")).toBe(true)
  expect(needsChat(row({ sessionID: "ses_old", action: { type: "code", code: "" } }), "ses_old")).toBe(true)
  expect(needsChat(row(), "ses_other")).toBe(false)
  expect(needsChat(row({ status: "done" }), "ses_old")).toBe(false)
})

test("a kept automation goes on in a chat of its own, and the old one goes last", async () => {
  const { did, api } = door()

  await moveOut(api, row({ status: "paused", expires: 0 }), chat)
  expect(did).toEqual([
    ["chat", expect.objectContaining({ title: "Check the shop", agent: "build", location: { directory: "/shop" } })],
    [
      "automation",
      expect.objectContaining({
        name: "Check the shop",
        trigger: { type: "every", every: "1h", tz: "America/Phoenix" },
        action: { type: "prompt", prompt: "Look at the shop", to: { session: "ses_own" } },
        expires: "1970-01-01T00:00:00.000Z",
      }),
    ],
    ["pause", { automationID: "aut_new" }],
    ["automation gone", { automationID: "aut_shop" }],
  ])
})

const steps = (did: readonly unknown[]) => did.map((item) => (item as unknown[])[0])

test("the new chat takes the old one's own choice, before the automation is made", async () => {
  const { did, api } = door({ kept: { now: { mode: "ask" }, from: "chat" } })

  await moveOut(api, row(), chat)
  expect(steps(did)).toEqual(["chat", "choice", "automation", "automation gone"])
  expect(did[1]).toEqual(["choice", { sessionID: "ses_own", choice: { mode: "ask" } }])
})

test("the choice for every chat is not copied: there Just go still asks a few things, in one chat it asks nothing", async () => {
  const { did, api } = door({ kept: { now: { mode: "go" }, from: "everything" } })

  await moveOut(api, row(), chat)
  expect(steps(did)).toEqual(["chat", "automation", "automation gone"])
})

test("an hour of Just go becomes Ask me first: what held before it cannot be read", async () => {
  const { did, api } = door({ kept: { now: { mode: "go", until: 9 }, from: "chat" } })

  await moveOut(api, row(), chat)
  expect(did[1]).toEqual(["choice", { sessionID: "ses_own", choice: { mode: "ask" } }])
})

test("the limit from another chat's words goes along, and nothing else the chat keeps", async () => {
  const from = { sessionID: "ses_other", title: "Other", mode: "big" }
  const { did, api } = door({ kept: { now: { mode: "big" }, from: "chat" } })

  await moveOut(api, row(), { ...chat, metadata: { "openrho/from": from, mine: 1 } })
  expect(did[0]).toEqual(["chat", expect.objectContaining({ metadata: { "openrho/from": from } })])
  expect(did[1]).toEqual(["choice", { sessionID: "ses_own", choice: { mode: "ask" } }])
})

test("one that waits for an event cannot move", () => {
  expect(canMove(row())).toBe(true)
  expect(canMove(row({ trigger: { type: "event", server: "ci", event: "done" } }))).toBe(false)
})

test.each(["choice", "automation"] as const)(
  "when the %s fails the old automation stands, and the empty chat goes",
  async (fail) => {
    const { did, api } = door({ kept: { now: { mode: "ask" }, from: "chat" }, fail })

    await expect(moveOut(api, row(), chat)).rejects.toThrow("no")
    expect(steps(did).at(-1)).toBe("chat gone")
    expect(steps(did)).not.toContain("automation gone")
  },
)
