import { expect, test } from "bun:test"
import { goOnIn, startIn, type GoOnApi } from "./flow"
import type { GoOnProgram } from "./model"

const codex: GoOnProgram = { id: "codex", name: "Codex", path: "C:\\Program Files\\Codex\\codex.exe" }

const kimi: GoOnProgram = { id: "kimi", name: "Kimi Code", path: "/usr/local/bin/kimi" }

const handover = "C:\\Users\\Jane Doe\\AppData\\Local\\rho\\handover\\ses_abc-20261224-153000.md"

function fixture() {
  const calls: unknown[][] = []

  const forbidden = (name: string) => () => {
    calls.push([name])
    throw new Error("the chat must not change")
  }

  const api: GoOnApi & { prompt: () => void; createSession: () => void } = {
    handover: async (sessionID) => {
      calls.push(["handover", sessionID])

      return { path: handover }
    },
    createTerminal: async (input) => {
      calls.push(["terminal", input])

      return { id: "pty_1" }
    },
    openPanel: (terminalID) => {
      calls.push(["panel", terminalID])
    },
    copy: async (text) => {
      calls.push(["clipboard", text])
    },
    remember: (id) => {
      calls.push(["remember", id])
    },
    prompt: forbidden("prompt"),
    createSession: forbidden("createSession"),
  }

  return { api, calls }
}

test("goes on in Codex in the chat's folder with the hand-over as its first message, and leaves the chat alone", async () => {
  const { api, calls } = fixture()

  const result = await goOnIn(api, {
    sessionID: "ses_abc",
    cwd: "C:\\Users\\Jane Doe\\work\\shop",
    program: codex,
  })

  expect(result).toEqual({ ok: true, clipboard: false })
  expect(calls).toEqual([
    ["handover", "ses_abc"],
    [
      "terminal",
      {
        sessionID: "ses_abc",
        command: "C:\\Program Files\\Codex\\codex.exe",
        args: ["Read " + handover + " and go on."],
        cwd: "C:\\Users\\Jane Doe\\work\\shop",
        title: "Codex",
        env: {},
      },
    ],
    ["remember", "codex"],
    ["panel", "pty_1"],
  ])
})

test("Kimi Code starts without a message and its first message is put on the clipboard", async () => {
  const { api, calls } = fixture()

  const result = await goOnIn(api, { sessionID: "ses_abc", cwd: "/work/shop", program: kimi })

  expect(result).toEqual({ ok: true, clipboard: true })
  expect(calls).toContainEqual(["clipboard", "Read " + handover + " and go on."])
  const terminal = calls.find((call) => call[0] === "terminal")
  // SAFETY: the terminal call is the GoOnTerminalInput this test's own fake recorded.
  expect((terminal?.[1] as { args: string[] }).args).toEqual([])
})

test("a hand-over that cannot be written starts no terminal and says so", async () => {
  const { api, calls } = fixture()

  api.handover = async () => {
    calls.push(["handover"])

    throw new Error("no data folder")
  }

  const result = await goOnIn(api, { sessionID: "ses_abc", cwd: "/work/shop", program: kimi })

  expect(result).toMatchObject({ ok: false })
  expect(calls).toEqual([["handover"]])
})

test("a new chat starts in Codex with the person's words, and no hand-over is written", async () => {
  const { api, calls } = fixture()
  const words = "Build the shop"

  expect(await startIn(api, { sessionID: "ses_new", cwd: "/work/shop", program: codex, words })).toEqual({
    ok: true,
    clipboard: false,
  })
  expect(calls.map((call) => call[0])).toEqual(["terminal", "remember", "panel"])
  expect(calls[0]?.[1]).toMatchObject({ sessionID: "ses_new", cwd: "/work/shop", args: [words], title: "Codex" })
})
