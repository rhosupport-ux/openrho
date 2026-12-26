import { describe, expect, test } from "bun:test"
import {
  backTo,
  chatFolder,
  chatName,
  firstSide,
  isChatFolder,
  ownAgents,
  sideOf,
  startSide,
  chatModels,
  talksTo,
  turnsToCode,
} from "./chat-side-model"

describe("firstSide", () => {
  test("a developer, and somebody who already had chats, keep the Code side", () => {
    expect(firstSide({ role: "developer", workedBefore: false })).toBe("code")
    expect(firstSide({ role: "student", workedBefore: true })).toBe("code")
    expect(firstSide({ role: null, workedBefore: true })).toBe("code")
  })

  test("everybody else starts in Chat, including somebody who never answered", () => {
    expect(firstSide({ role: "student", workedBefore: false })).toBe("chat")
    expect(firstSide({ role: "business_owner", workedBefore: false })).toBe("chat")
    expect(firstSide({ role: "other", workedBefore: false })).toBe("chat")
    expect(firstSide({ role: null, workedBefore: false })).toBe("chat")
    expect(firstSide({ role: undefined, workedBefore: false })).toBe("chat")
  })
})

describe("the very first start", () => {
  test("waits until it is known who this is", () => {
    expect(startSide({ late: false })).toBeUndefined()
    expect(startSide({ role: null, late: false })).toBeUndefined()
    expect(startSide({ workedBefore: false, late: false })).toBeUndefined()
  })

  test("a newcomer starts in Chat, whoever worked here before does not", () => {
    expect(startSide({ role: null, workedBefore: false, late: false })).toBe("chat")
    expect(startSide({ role: "student", workedBefore: false, late: false })).toBe("chat")
    expect(startSide({ workedBefore: true, late: false })).toBe("code")
    expect(startSide({ role: "developer", late: false })).toBe("code")
  })

  test("a slow start keeps what was there", () => {
    expect(startSide({ role: null, late: true })).toBe("code")
  })

  test("a newcomer who then says they write code goes to Code, once", () => {
    const said = { now: "developer", before: null, side: "chat", workedBefore: false } as const

    expect(turnsToCode(said)).toBe(true)
    expect(turnsToCode({ ...said, now: "student" })).toBe(false)
    // Read at the start, not said just now.
    expect(turnsToCode({ ...said, before: undefined })).toBe(false)
    expect(turnsToCode({ ...said, before: "developer" })).toBe(false)
    expect(turnsToCode({ ...said, side: "code" })).toBe(false)
  })
})

describe("sideOf", () => {
  test("only the chat agent is the Chat side", () => {
    expect(sideOf("chat")).toBe("chat")
    expect(sideOf("build")).toBe("code")
    expect(sideOf("plan")).toBe("code")
    expect(sideOf(undefined)).toBe("code")
  })
})

describe("chatFolder", () => {
  const when = new Date(2026, 11, 24, 9, 30)

  test("a Linux home keeps slashes, and the day is padded", () => {
    expect(chatFolder("/home/me", when, "0f8c1d2e-aaaa-bbbb-cccc-ddddeeeeffff")).toBe(
      "/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e",
    )
    expect(chatFolder("/home/me/", new Date(2026, 0, 5, 8, 0), "0f8c1d2e")).toBe(
      "/home/me/OpenRho/Chats/2026-01-05-0f8c1d2e",
    )
  })

  test("a Windows home keeps its backslashes", () => {
    expect(chatFolder("C:\\Users\\me", when, "0F8C1D2E-AAAA-BBBB-CCCC-DDDDEEEEFFFF")).toBe(
      "C:\\Users\\me\\OpenRho\\Chats\\2026-12-24-0f8c1d2e",
    )
    expect(chatFolder("C:\\Users\\me\\", when, "0f8c1d2e")).toBe("C:\\Users\\me\\OpenRho\\Chats\\2026-12-24-0f8c1d2e")
  })

  test("a home at the root of a drive or the file system still joins once", () => {
    expect(chatFolder("/", when, "0f8c1d2e")).toBe("/OpenRho/Chats/2026-12-24-0f8c1d2e")
    expect(chatFolder("C:\\", when, "0f8c1d2e")).toBe("C:\\OpenRho\\Chats\\2026-12-24-0f8c1d2e")
  })
})

describe("isChatFolder", () => {
  test("a chat's folder is known on every system, and nothing beside it", () => {
    const when = new Date(2026, 11, 24)

    for (const home of ["/home/me", "/Users/me/", "C:\\Users\\me"])
      expect(isChatFolder(chatFolder(home, when, "0f8c1d2e"))).toBe(true)

    for (const other of [
      "/home/me",
      "/home/me/OpenRho/Chats",
      "/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e/app",
      "/home/me/OpenRho/Chats/2026-12-24",
      "/home/me/Chats/2026-12-24-0f8c1d2e",
    ])
      expect(isChatFolder(other)).toBe(false)
  })
})

describe("chatName", () => {
  const when = new Date(2026, 11, 24, 23, 59)

  test("eight letters or digits, from whatever the id holds", () => {
    expect(chatName(when, "0f8c1d2e-aaaa-bbbb-cccc-ddddeeeeffff")).toBe("2026-12-24-0f8c1d2e")
    expect(chatName(when, "ABCDEFGH")).toBe("2026-12-24-abcdefgh")
    expect(chatName(when, "a-b-c")).toBe("2026-12-24-abc00000")
  })
})

describe("whom a chat is with", () => {
  test("only agents the person made, that can be talked to", () => {
    const agents = [
      { id: "chat", mode: "primary" },
      { id: "build", mode: "primary" },
      { id: "explore", mode: "subagent" },
      { id: "duke", mode: "all" },
      { id: "helper", mode: "subagent" },
      { id: "old", mode: "primary", hidden: true },
    ]

    expect(ownAgents(agents).map((agent) => agent.id)).toEqual(["duke"])
  })

  test("is read from the chat, and is Rho when nothing stands there", () => {
    expect(talksTo({ chatAgent: "duke" })).toBe("duke")
    expect(talksTo({ chatAgent: 3 })).toBeUndefined()
    expect(talksTo(undefined)).toBeUndefined()
  })
})

describe("the model a chat starts on", () => {
  const picked = (agent?: string) => (agent ? { duke: "picked with duke" }[agent] : "picked with rho")

  test("is the agent's own, then the one last picked with it, then the one last picked with Rho", () => {
    expect(chatModels({ name: "duke", model: "duke's" }, picked)).toEqual([
      "duke's",
      "picked with duke",
      "picked with rho",
    ])
    expect(chatModels({ name: "vera" }, picked)).toEqual([undefined, undefined, "picked with rho"])
    expect(chatModels(undefined, picked)).toEqual(["picked with rho"])
  })
})

describe("going back to a side", () => {
  const left = { sessionId: "ses_1" }

  test("opens the chat left open there", () => {
    expect(backTo(left, () => ({ agent: "chat", time: {} }), "chat")).toBe(left)
    expect(backTo(left, () => ({ agent: "build", time: {} }), "code")).toBe(left)
  })

  test("is the new chat when that one was deleted, put away or is of the other side", () => {
    expect(backTo(undefined, () => ({ agent: "chat", time: {} }), "chat")).toBeUndefined()
    expect(backTo(left, () => undefined, "chat")).toBeUndefined()
    expect(backTo(left, () => ({ agent: "chat", time: { archived: 5 } }), "chat")).toBeUndefined()
    expect(backTo(left, () => ({ agent: "build", time: {} }), "chat")).toBeUndefined()
  })
})
