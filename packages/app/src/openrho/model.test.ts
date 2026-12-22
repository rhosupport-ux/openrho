import { describe, expect, test } from "bun:test"
import { timelineCategories } from "@opencode/session-ui/timeline/detail"
import {
  accountMeter,
  agentName,
  chatState,
  creditCard,
  inboxState,
  machinePick,
  OPENRHO_TIMELINE,
  outOfCredit,
  thisComputer,
  toolCard,
  toolView,
} from "./model"

describe("agentName", () => {
  test("a chat is rho, Claude or Codex by the provider it runs on (no other harness is built in)", () => {
    expect(agentName("rhobear")).toBe("rho")
    expect(agentName("claude-agent")).toBe("Claude")
    expect(agentName("chatgpt")).toBe("Codex")
    expect(agentName("openai-subscription")).toBe("Codex")
    expect(agentName("deepinfra")).toBe("rho")
    expect(agentName(undefined)).toBe("rho")
  })
})

describe("chatState", () => {
  const base = { running: false, needsYou: false, unread: false, ended: false, machineOff: false }
  test("the most urgent state wins", () => {
    expect(chatState({ ...base, machineOff: true, running: true })).toBe("unavailable")
    expect(chatState({ ...base, needsYou: true, running: true })).toBe("needs-you")
    expect(chatState({ ...base, running: true, unread: true })).toBe("working")
    expect(chatState({ ...base, unread: true })).toBe("new")
    expect(chatState({ ...base, ended: true })).toBe("ended")
    expect(chatState(base)).toBe("idle")
  })
})

describe("toolCard", () => {
  test("OpenCode's tools read as the mockup's cards", () => {
    expect(toolCard({ name: "websearch", input: { query: "bakery sites" }, status: "completed" })).toEqual({
      icon: "search",
      title: { key: "openrho.tool.search" },
      summary: "bakery sites",
      state: "done",
    })
    expect(
      toolCard({
        name: "write",
        input: { filePath: "/home/me/site/index.html", content: "a\nb\nc" },
        status: "completed",
      }),
    ).toEqual({ icon: "files", title: { key: "openrho.tool.write" }, summary: "index.html · 3 lines", state: "done" })
    expect(
      toolCard({
        name: "bash",
        input: { command: "npx serve site", description: "Start the preview" },
        status: "running",
      }),
    ).toEqual({ icon: "shell", title: { key: "openrho.tool.command" }, summary: "Start the preview", state: "running" })
    expect(toolCard({ name: "imagine_generate", input: { prompt: "Photo of the bread" }, status: "error" })).toEqual({
      icon: "imagine",
      title: { key: "openrho.tool.imagine" },
      summary: "Photo of the bread",
      state: "failed",
    })
    expect(toolCard({ name: "forge_generate", input: { prompt: "a mug" }, status: "completed" })).toEqual({
      icon: "forge",
      title: { key: "openrho.tool.forge" },
      summary: "a mug",
      state: "done",
    })
    expect(toolCard({ name: "read", input: { filePath: "src/app.ts" }, status: "streaming" }).state).toBe("running")
    expect(toolCard({ name: "mystery", input: {}, status: "completed" })).toEqual({
      icon: "core",
      title: { text: "mystery" },
      summary: "",
      state: "done",
    })
  })
})

describe("inboxState", () => {
  // The sidebar's chats show the mockup's words; OpenCode's inbox already knows each chat's status.
  test.each([
    ["approval", "needs-you"],
    ["input", "needs-you"],
    ["working", "working"],
    ["failed", "failed"],
    ["done", "new"],
    ["ready", "idle"],
  ] as const)("%s -> %s", (status, expected) => {
    expect(inboxState(status)).toBe(expected)
  })
})

describe("accountMeter", () => {
  // The RHOBEAR provider names itself "RHOBEAR · $x left" (core plugin/provider/rhobear.ts); the meter reads that.
  test("credit from the provider's name", () => {
    expect(accountMeter("RHOBEAR · $18.42 left")).toEqual({ kind: "credit", credit: "$18.42", empty: false })
    expect(accountMeter("RHOBEAR · $0.00 left")).toEqual({ kind: "credit", credit: "$0.00", empty: true })
  })
  test("a plan's credits, so a person who just bought one is not told they are out of credit", () => {
    expect(accountMeter("RHOBEAR · 2,950 plan credits left")).toEqual({ kind: "plan", credit: "2,950", empty: false })
    expect(accountMeter("RHOBEAR · 0 plan credits left")).toEqual({ kind: "plan", credit: "0", empty: true })
  })
  test("nothing to show before the balance loads or when signed out", () => {
    expect(accountMeter("RHOBEAR")).toBeUndefined()
    expect(accountMeter(undefined)).toBeUndefined()
  })
})

describe("OPENRHO_TIMELINE", () => {
  // builds-2: every step is its own card, closed until opened.
  test("every category stands alone; steps with details start closed", () => {
    for (const category of timelineCategories) expect(OPENRHO_TIMELINE[category].placement).toBe("separate")
    expect([OPENRHO_TIMELINE.shell.details, OPENRHO_TIMELINE.edit.details, OPENRHO_TIMELINE.thinking.details]).toEqual([
      "collapsed",
      "collapsed",
      "collapsed",
    ])
  })
})

describe("toolCard edge cases", () => {
  test("a tool named like an Object property is an unknown tool, not a crash", () => {
    for (const name of ["constructor", "toString", "hasOwnProperty"]) {
      expect(toolCard({ name, input: {}, status: "running" })).toEqual({
        icon: "core",
        title: { text: name },
        summary: "",
        state: "running",
      })
    }
  })
  test("a Windows path shows its file name", () => {
    expect(
      toolCard({ name: "read", input: { filePath: "C:\\Users\\me\\site\\index.html" }, status: "completed" }).summary,
    ).toBe("index.html")
  })
  test("a file ending in a newline counts its lines, not one more", () => {
    expect(
      toolCard({ name: "write", input: { filePath: "a.txt", content: "a\nb\nc\n" }, status: "completed" }).summary,
    ).toBe("a.txt · 3 lines")
  })
})

describe("outOfCredit", () => {
  // core plugin/provider/rhobear.ts rewrites the gateway's 402 to this sentence.
  test("the RHOBEAR balance error, with or without its link", () => {
    expect(outOfCredit("Your RHOBEAR balance has run out. Add credit at https://api.rhobear.ai/buy/api")).toBe(true)
    expect(outOfCredit("Error: Your RHOBEAR balance has run out.")).toBe(true)
  })
  test("any other error keeps OpenCode's card", () => {
    expect(outOfCredit("Rate limited: try again in 30 seconds")).toBe(false)
  })
})

describe("toolView", () => {
  test("outside OpenRho's frame every tool keeps OpenCode's row", () => {
    expect(toolView(false, "read")).toBe("opencode")
  })
  test("tools that ask the person something or track work keep OpenCode's row in the frame too", () => {
    for (const tool of ["question", "request_secret", "todowrite", "subagent", "task"])
      expect(toolView(true, tool)).toBe("opencode")
  })
  test("a script keeps OpenCode's row, which shows its calls, output, runtime error and code", () => {
    expect(toolView(true, "execute")).toBe("opencode")
  })
  test("any other tool is a card in the frame", () => {
    expect(toolView(true, "read")).toBe("card")
  })
})

describe("creditCard", () => {
  const out = "Your RHOBEAR balance has run out."
  test("the amber card only for the balance error, only in the frame", () => {
    expect(creditCard(true, out)).toBe(true)
    expect(creditCard(false, out)).toBe(false)
    expect(creditCard(true, "Rate limited")).toBe(false)
  })
})

describe("machinePick", () => {
  test("the current machine just closes the menu; another opens OpenCode's location picker", () => {
    expect(machinePick(true)).toBe("close")
    expect(machinePick(false)).toBe("move")
  })
})

describe("thisComputer", () => {
  test("the app's own unnamed loopback server is this computer", () => {
    expect(thisComputer({}, "http://127.0.0.1:4096")).toBe(true)
    expect(thisComputer({}, "http://localhost:4096")).toBe(true)
  })
  test("a named server keeps its name, and a remote one is never this computer", () => {
    expect(thisComputer({ displayName: "Studio" }, "http://127.0.0.1:4096")).toBe(false)
    expect(thisComputer({}, "https://box.example.test")).toBe(false)
    expect(thisComputer({}, undefined)).toBe(false)
  })
})
