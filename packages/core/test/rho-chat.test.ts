import { describe, expect, test } from "bun:test"
import { ToolDefinition } from "@openrho/ai/effect"
import { RhoChat } from "@openrho/core/rho/chat"

const facts: RhoChat.Facts = {
  model: { name: "DeepSeek V4 Flash", pictures: false, reads: 1_000_000 },
  day: "Thursday, December 24, 2026",
  clock: "7:05 AM",
  timezone: "America/Phoenix",
  folder: "/home/sam/OpenRho/Chats/2026-12-24 a1b2",
  tools: ["automation_create", "webfetch", "websearch", "write", "composio_GMAIL_FETCH", "connectors_add", "skill"],
  connectors: [
    { name: "Composio", does: "Connects mail, calendar and files.", state: "connected", on: true },
    { name: "Notion", state: "needs_auth" },
  ],
  shop: ["Zapier", "Linear"],
  skills: [{ id: "report", does: "Write a report." }],
}

describe("what Rho Chat has right now", () => {
  test("says only what is there", () => {
    const text = RhoChat.have(facts)

    expect(text).toContain("DeepSeek V4 Flash")
    expect(text).toContain("You cannot see pictures")
    expect(text).toContain("America/Phoenix")
    expect(text).toContain("Thursday, December 24, 2026")
    expect(text).toContain("Composio: Connects mail, calendar and files.")
    expect(text).toMatch(/Notion.*sign-in/)
    expect(text).toContain("Zapier, Linear")
    expect(text).toContain("report: Write a report.")
  })

  test("a missing tool is said to be missing", () => {
    const text = RhoChat.have({ ...facts, tools: [], connectors: [], shop: [], skills: [] })

    expect(text).toContain("no web search")
    expect(text).toContain("no timers")
    expect(text).not.toContain("Skills")
    expect(text).toContain("No connectors")
  })

  test("a connected one that is off here is said to be off, not missing", () => {
    const text = RhoChat.have({ ...facts, connectors: [{ name: "Notion", does: "Pages.", state: "connected" }] })

    expect(text).toContain("off in this chat, you have none of their tools: Notion.")
    expect(text).not.toContain("Notion: Pages.")
    expect(text).not.toContain("No connectors")
  })

  test("a later minute alone is one short line, a new connector says the list again", () => {
    expect(RhoChat.changed(facts, { ...facts, clock: "7:10 AM" })).toBe("It is now 7:10 AM.")
    expect(RhoChat.changed(facts, { ...facts, shop: ["Linear"] })).toContain("WHAT YOU HAVE RIGHT NOW")
  })

  test("a new day says the list again, so the next days are today's", () => {
    const line = RhoChat.changed(facts, { ...facts, day: "Friday, December 25, 2026", clock: "12:05 AM" })

    expect(line).toContain("WHAT YOU HAVE RIGHT NOW")
    expect(line).toContain("Friday, December 25, 2026, 12:05 AM")
    expect(line).toContain("Saturday, December 26")
  })

  test("the prompt is Rho's own and leaves no hole", () => {
    expect(RhoChat.PROMPT).toStartWith("You are Rho")
    expect(RhoChat.PROMPT).not.toContain("{{")
    expect(RhoChat.PROMPT).toContain("automation_create")
  })
})

describe("a claim nothing stands behind", () => {
  test.each([
    "I checked your mail: nothing new.",
    "I've read your inbox. Three mails need an answer.",
    "I just looked at your calendar and you're free.",
    "I sent the email to your mom.",
    "Done, I have set a timer for 7 AM.",
  ])("is seen: %s", (text) => expect(RhoChat.claims(text)).toBe(true))

  test.each([
    "I can read your mail once it is connected.",
    "Shall I check your calendar?",
    "I haven't read your mail.",
    "I couldn't send the email.",
    'You said: "I sent the email".',
    "If I checked your mail, I would tell you.",
  ])("is not seen in: %s", (text) => expect(RhoChat.claims(text)).toBe(false))

  test("acknowledging the person's own message is not a claim about a connector", () => {
    const messages = [
      { type: "user", id: "u", content: [{ type: "text", text: "My landlord wrote this: the rent goes up." }] },
      {
        type: "assistant",
        id: "a",
        content: [{ type: "text", text: "I read your message, and I understand: the rent goes up." }],
      },
    ] as never

    expect(RhoChat.claims("I read your message, and I understand.")).toBe(false)
    expect(RhoChat.madeUp(messages)).toBe(false)
  })

  test.each(["I sent the message.", "I read your new messages.", "I've checked your messages."])(
    "but this is one: %s",
    (text) => expect(RhoChat.claims(text)).toBe(true),
  )
})

describe("a chat's own folder", () => {
  test("is one straight inside the folder of all chats", () => {
    expect(RhoChat.ownFolder("/home/sam", "/home/sam/OpenRho/Chats/2026-12-24 a1b2")).toBe(true)
    expect(RhoChat.ownFolder("/home/sam", "/home/sam/OpenRho/Chats")).toBe(false)
    expect(RhoChat.ownFolder("/home/sam", "/home/sam/OpenRho/Chats/a/b")).toBe(false)
    expect(RhoChat.ownFolder("/home/sam", "/etc/new")).toBe(false)
  })
})

describe("the coding tools", () => {
  test("stay out, a connector's own never does", () => {
    expect(
      ["shell", "subagent", "machine_copy", "openrho_models", "artifact_create", "browser_navigate"].every(
        RhoChat.hides,
      ),
    ).toBe(true)
    expect(
      ["websearch", "webfetch", "write", "read", "skill", "automation_create", "connectors_add", "vault_search"].some(
        RhoChat.hides,
      ),
    ).toBe(false)
  })
})

describe("a small start", () => {
  test("a skill is one short sentence", () => {
    expect(RhoChat.inShort("Plans a week of dinners. Use when someone asks what to cook.")).toBe(
      "Plans a week of dinners.",
    )
    expect(RhoChat.inShort(`Does ${"many ".repeat(80)}things`).length).toBeLessThan(150)
  })

  test("a timer only ever asks a model", () => {
    const tool = RhoChat.brief(
      ToolDefinition.make({ name: "automation_create", description: "long", inputSchema: { type: "object" } }),
    )

    expect(JSON.stringify(tool.inputSchema)).not.toMatch(/shell|code/)
    expect(JSON.stringify(tool).length).toBeLessThan(1500)
  })

  test("our coding skills are not in the list, the person's own are", () => {
    expect(
      RhoChat.listed([
        { id: "codemode-agents", description: "Scripts." },
        { id: "dinner", description: "Plans dinners. Use it at five." },
        { id: "silent" },
      ]),
    ).toEqual([{ id: "dinner", does: "Plans dinners." }])
  })

  test("any other tool stays as it is", () => {
    const tool = ToolDefinition.make({ name: "mail_send", description: "Send", inputSchema: { type: "object" } })
    expect(RhoChat.brief(tool)).toBe(tool)
  })

  test("the next days stand there by name, over the end of a year too", () => {
    expect(RhoChat.ahead("Thursday, December 24, 2026")).toBe(
      "Friday, December 25; Saturday, December 26; Sunday, December 27; Monday, December 28; Tuesday, December 29; Wednesday, December 30; Thursday, December 31",
    )
    expect(RhoChat.ahead("Wednesday, December 30, 2026")).toStartWith("Thursday, December 31; Friday, January 1;")
  })

  test("a search of earlier chats is not taken for a look into a connector that is off", () => {
    const tool = RhoChat.brief(
      ToolDefinition.make({ name: "vault_search", description: "long", inputSchema: { type: "object" } }),
    )
    expect(tool.description).toContain("does not look in their connectors")
  })

  test("what is here already is not looked for in the Marketplace", () => {
    expect(RhoChat.OFF_HERE).toContain("call connectors_on now")
    expect(RhoChat.isHere("mail inbox", ["calendar", "mail"])).toBe(true)
    expect(RhoChat.isHere("gmail", ["claude_ai_Gmail"])).toBe(true)
    expect(RhoChat.isHere("issues", ["calendar", "mail"])).toBe(false)
    expect(RhoChat.isHere(undefined, ["mail"])).toBe(false)
  })
})
