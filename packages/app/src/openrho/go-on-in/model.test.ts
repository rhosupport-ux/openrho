import { describe, expect, test } from "bun:test"
import {
  chatTitle,
  goOnSentence,
  goOnTerminal,
  rememberIn,
  shouldAsk,
  STARTED_IN,
  startedIn,
  terminalWith,
  wordsFor,
  type GoOnProgram,
} from "./model"

const program = (id: GoOnProgram["id"], path = "/usr/local/bin/" + id): GoOnProgram => ({
  id,
  name: { claude: "Claude Code", codex: "Codex", pi: "Pi", kimi: "Kimi Code", grok: "Grok Build" }[id],
  path,
})

const file = "/home/jane/.local/share/rho/handover/ses_abc-20261224-153000.md"

describe("the first message", () => {
  test("is the sentence the brief asks for", () => {
    expect(goOnSentence(file)).toBe("Read " + file + " and go on.")
  })

  test("is an argument for Claude, Codex and Pi", () => {
    for (const id of ["claude", "codex", "pi"] as const) {
      const plan = goOnTerminal(program(id), file)
      expect(plan.command).toBe("/usr/local/bin/" + id)
      expect(plan.args).toEqual(["Read " + file + " and go on."])
      expect(plan.clipboard).toBeUndefined()
    }
  })

  test("is left on the clipboard for Kimi Code and Grok Build, which start without a message", () => {
    for (const id of ["kimi", "grok"] as const) {
      const plan = goOnTerminal(program(id), file)
      expect(plan.command).toBe("/usr/local/bin/" + id)
      expect(plan.args).toEqual([])
      expect(plan.clipboard).toBe("Read " + file + " and go on.")
    }
  })

  test("keeps a Windows path with spaces as one command and one argument, never a shell string", () => {
    const windows = program("claude", "C:\\Program Files\\Claude\\claude.exe")
    const handover = "C:\\Users\\Jane Doe\\AppData\\Local\\rho\\handover\\ses_abc-20261224-153000.md"
    const plan = goOnTerminal(windows, handover)
    expect(plan.command).toBe("C:\\Program Files\\Claude\\claude.exe")
    expect(plan.args).toHaveLength(1)
    expect(plan.args[0]).toBe("Read " + handover + " and go on.")
    expect(plan.args[0]?.includes("&")).toBe(false)
  })

  test("a quote in the folder name stays inside the one argument", () => {
    const plan = goOnTerminal(program("codex"), "C:\\Users\\O'Brien \\handover\\a.md")
    expect(plan.args).toEqual(["Read C:\\Users\\O'Brien \\handover\\a.md and go on."])
  })
})

describe("the rules sentence", () => {
  test("is asked once per program and kept", () => {
    let said: readonly string[] = []
    expect(shouldAsk("codex", said)).toBe(true)
    said = rememberIn(said, "codex")
    expect(shouldAsk("codex", said)).toBe(false)
    expect(shouldAsk("claude", said)).toBe(true)
    said = rememberIn(said, "claude")
    said = rememberIn(said, "claude")
    expect(said).toEqual(["codex", "claude"])
    expect(shouldAsk("kimi", said)).toBe(true)
  })
})

describe("a new chat that starts in another program", () => {
  test("the person's words are its first message, whole and as one argument", () => {
    const words = 'Fix the "total"\nand keep 100% & more'
    expect(terminalWith(program("claude"), words)).toEqual({ command: "/usr/local/bin/claude", args: [words] })
    expect(terminalWith(program("codex", "C:\\codex\\codex.exe"), words).args).toEqual([words])
  })

  test("words that begin like a switch stay words", () => {
    expect(terminalWith(program("claude"), "--help me").args).toEqual([" --help me"])
  })

  test("a .cmd file of Windows never gets signs it would read as a command", () => {
    const cmd = program("claude", "C:\\Users\\Jane\\npm\\claude.CMD")

    for (const words of ["one & two", 'say "hi"', "%PATH%", "two\nlines"])
      expect(terminalWith(cmd, words)).toEqual({ command: cmd.path, args: [], clipboard: words })
    expect(terminalWith(cmd, "Fix the total").args).toEqual(["Fix the total"])
  })

  test("a file of this computer goes along by its path", () => {
    expect(
      wordsFor([
        { type: "text", content: "Read this ", start: 0, end: 10 },
        { type: "path", id: "a", filename: "plan.pdf", mime: "application/pdf", path: "/home/jane/plan.pdf" },
      ]),
    ).toBe("Read this\n/home/jane/plan.pdf")
  })

  test("the chat is called by the first line, cut at a word", () => {
    expect(chatTitle("Fix the total\nplease")).toBe("Fix the total")
    expect(chatTitle("Make the invoice page show the total with tax for every country we sell to")).toBe(
      "Make the invoice page show the total with tax for every…",
    )
  })

  test("the chat keeps the name of the program it started in", () => {
    expect(startedIn({ [STARTED_IN]: "Codex" })).toBe("Codex")
    expect(startedIn({ [STARTED_IN]: 1 })).toBeUndefined()
    expect(startedIn(undefined)).toBeUndefined()
  })
})
