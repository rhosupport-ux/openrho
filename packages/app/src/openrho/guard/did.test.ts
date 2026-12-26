import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openrho/client/promise"
import { DID_PAGE, pageOf, whatItDid } from "./did"

type Json = Record<string, unknown>

const tool = (name: string, input: Json, metadata: Json = {}, status = "completed", text = "") => ({
  type: "tool",
  id: `${name}-${JSON.stringify(input)}`,
  name,
  state: { status, input, metadata, content: [{ type: "text", text }], error: { type: "unknown", message: "Failed" } },
  time: { created: 1 },
})

const shell = (command: string, status = "completed") => tool("shell", { command }, {}, status)
const execute = (calls: number) =>
  tool("execute", { code: "…" }, { toolCalls: Array.from({ length: calls }, () => ({ tool: "read" })) })
const wrote = (file: string, verb = "Created") =>
  tool("write", { path: file }, { file }, "completed", `${verb} file successfully: ${file}`)
const edit = (file: string) => tool("edit", { path: file }, { files: [{ file, status: "modified" }] })
const patch = (file: string, status: string) => tool("patch", { patch: "" }, { files: [{ file, status }] })

let count = 0

const user = () => ({ type: "user", id: `msg_${++count}`, text: "Hello", time: { created: 1 } })

const assistant = (...content: unknown[]) => ({
  type: "assistant",
  id: `msg_${++count}`,
  time: { created: 1 },
  content,
})

// SAFETY: the rule reads only these fields of a message.
const chat = (...messages: unknown[]) => messages as SessionMessageInfo[]

describe("whatItDid", () => {
  test("commands and files, newest first, each saying where it happened", () => {
    const first = assistant(shell("bun test"), wrote("knox.md"))
    const second = assistant(edit("knox.md"))
    const done = whatItDid(chat(user(), first, user(), second))

    expect(done.map((item) => [item.kind, item.change, item.name])).toEqual([
      ["file", "changed", "knox.md"],
      ["file", "made", "knox.md"],
      ["command", undefined, "bun test"],
    ])
    expect(done.at(-1)?.messageID).toBe(first.id)
    expect(done[0]?.messageID).toBe(second.id)
  })

  test("a script is one command, with how many steps it took", () => {
    const [item] = whatItDid(chat(user(), assistant(execute(7))))
    expect(item?.kind).toBe("command")
    expect(item?.steps).toBe(7)
  })

  test("reading, searching and thinking are not things it did", () => {
    const done = whatItDid(
      chat(
        user(),
        assistant(
          tool("read", { path: "a.md" }),
          tool("grep", { pattern: "x" }),
          tool("list", {}),
          tool("skill", { name: "ponytail" }),
          tool("subagent", { prompt: "look" }),
          tool("todowrite", { todos: [] }),
        ),
      ),
    )
    expect(done).toEqual([])
  })

  test("what went out: a page it fetched, a search it ran, a connector it used", () => {
    const done = whatItDid(
      chat(
        user(),
        assistant(
          tool("webfetch", { url: "https://example.com/prices" }),
          tool("websearch", { query: "candle prices" }),
          tool("mail_list_mail", {}, { readOnly: true }),
        ),
      ),
    )

    expect(done.map((item) => [item.kind, item.name])).toEqual([
      ["tool", "mail_list_mail"],
      ["web", "candle prices"],
      ["web", "https://example.com/prices"],
    ])
  })

  test("a connector whose name says it sends is a send", () => {
    const [item] = whatItDid(chat(user(), assistant(tool("mail_send_mail", { to: "a@b.c" }))))
    expect(item?.kind).toBe("send")
    expect(item?.name).toBe("mail_send_mail")
  })

  test("a deletion and a failure are told as they are", () => {
    const done = whatItDid(chat(user(), assistant(patch("old.txt", "deleted"), shell("bun test", "error"))))
    expect(done.map((item) => [item.kind, item.change, item.failed])).toEqual([
      ["command", undefined, true],
      ["file", "deleted", false],
    ])
  })

  test("a call still being written is not listed yet", () => {
    expect(whatItDid(chat(user(), assistant(shell("bun test", "streaming"))))).toEqual([])
  })

  test("a file a failed script made is not failed", () => {
    const done = whatItDid(
      chat(
        user(),
        assistant(
          tool(
            "execute",
            { code: "…" },
            {
              toolCalls: [{ tool: "Bun", status: "completed" }],
              files: [{ file: "out.txt", status: "added" }],
            },
            "error",
          ),
        ),
      ),
    )

    expect(done.find((item) => item.kind === "file")?.failed).toBe(false)
    expect(done.find((item) => item.kind === "command")?.failed).toBe(true)
  })

  test("a script with no steps is a script, not a command with no name", () => {
    const [item] = whatItDid(chat(user(), assistant(execute(0))))
    expect(item?.script).toBe(true)
    expect(item?.name).toBe("")
  })

  test("a chat with five thousand calls opens on one page of fifty", () => {
    const many = Array.from({ length: 5000 }, (_, index) => shell(`echo ${index}`))
    const done = whatItDid(chat(user(), assistant(...many)))

    expect(done).toHaveLength(5000)
    expect(done[0]?.name).toBe("echo 4999")
    expect(pageOf(done, 0)).toHaveLength(DID_PAGE)
    expect(pageOf(done, 0)[0]?.name).toBe("echo 4999")
    expect(pageOf(done, 1)[0]?.name).toBe(`echo ${5000 - DID_PAGE - 1}`)
    expect(pageOf(done, 99)).toHaveLength(5000 - DID_PAGE * 99)
    expect(pageOf(done, 100)).toEqual([])
    expect(pageOf(done, -1)).toEqual([])
  })
})
