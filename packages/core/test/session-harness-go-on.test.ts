import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DateTime } from "effect"
import { Agent } from "@openrho/schema/agent"
import { Model } from "@openrho/schema/model"
import { Provider } from "@openrho/schema/provider"
import { SessionMessage } from "@openrho/schema/session-message"
import { EnvSecretRedact } from "@openrho/core/env-secret/redact"
import { GoOn } from "@openrho/core/session/harness/go-on"
import { Programs } from "@openrho/core/session/harness/programs"

const chat = { id: "ses_abc", title: "Fix the login", directory: "/work/site" }
const at = (ms: number) => DateTime.makeUnsafe(ms)
const model = Model.Ref.make({ id: Model.ID.make("model"), providerID: Provider.ID.make("provider") })

const user = (id: string, text: string, created = 1) =>
  SessionMessage.User.make({ id: SessionMessage.ID.make(id), type: "user", text, time: { created: at(created) } })

const assistant = (
  id: string,
  text: string,
  created = 2,
  tools: ReadonlyArray<{ name: string; input: Record<string, unknown> }> = [],
) =>
  SessionMessage.Assistant.make({
    id: SessionMessage.ID.make(id),
    type: "assistant",
    agent: Agent.ID.make("build"),
    model,
    content: [
      { type: "text", text },
      ...tools.map((tool, index) =>
        SessionMessage.AssistantTool.make({
          type: "tool",
          id: "tool_" + index,
          name: tool.name,
          state: SessionMessage.ToolStateCompleted.make({
            status: "completed",
            input: tool.input,
            content: [{ type: "text", text: "" }],
          }),
          time: { created: at(created) },
        }),
      ),
    ],
    time: { created: at(created) },
  })

const input = (messages: ReadonlyArray<SessionMessage.Info>, extra: Partial<GoOn.Input> = {}): GoOn.Input => ({
  chat,
  messages,
  branch: "fix/login",
  commit: "abc1234def5678",
  now: Date.UTC(2026, 11, 24, 15, 30, 0),
  ...extra,
})

describe("the hand-over file", () => {
  test("names the goal, what was done, the open steps, the folder, the branch, the last commit and the last two messages in full", () => {
    const text = GoOn.markdown(
      input([
        user("msg_1", "Add a login form to the shop."),
        assistant("msg_2", "I added the form.", 2, [
          { name: "edit", input: { path: "src/login.tsx" } },
          { name: "shell", input: { command: "bun test src/login.test.tsx" } },
        ]),
        user("msg_3", "Now make the error message say which field is wrong.", 3),
        assistant("msg_4", "Done: the message names the field.", 4, [
          {
            name: "todowrite",
            input: {
              todos: [
                { content: "Add the login form", status: "completed" },
                { content: "Name the field in the error", status: "in_progress" },
              ],
            },
          },
        ]),
      ]),
    )

    expect(text).toContain("Add a login form to the shop.")
    expect(text).toContain("/work/site")
    expect(text).toContain("fix/login")
    expect(text).toContain("abc1234def5678")
    expect(text).toContain("src/login.tsx")
    expect(text).toContain("bun test src/login.test.tsx")
    expect(text).toContain("- [ ] Name the field in the error")
    expect(text).toContain("- [x] Add the login form")
    expect(text).toContain("Now make the error message say which field is wrong.")
    expect(text).toContain("Done: the message names the field.")
  })

  test("understands the tool names another harness wrote, when its chat was imported", () => {
    const text = GoOn.markdown(
      input([
        user("msg_1", "Do it."),
        assistant("msg_2", "Done.", 2, [
          { name: "Write", input: { file_path: "src/header.tsx" } },
          { name: "Bash", input: { command: ["bun", "test"] } },
        ]),
      ]),
    )

    expect(text).toContain("Edited src/header.tsx")
    expect(text).toContain("Ran bun test")
  })

  test("an empty chat still makes a hand-over, and says nothing was asked", () => {
    const text = GoOn.markdown(input([]))
    expect(text).toContain("/work/site")
    expect(text).toContain("Nothing was asked")
    expect(text).not.toContain("## The last two messages")
  })

  test("a long chat keeps the goal and only the last two messages in full", () => {
    const messages = [
      user("msg_1", "Keep the goal visible."),
      ...Array.from({ length: 200 }, (_, index) =>
        index % 2 === 0
          ? user("msg_u" + index, "Middle user message number " + index, index + 10)
          : assistant("msg_a" + index, "Middle assistant message number " + index, index + 10),
      ),
      user("msg_last_u", "The newest thing I asked.", 900),
      assistant("msg_last_a", "The newest thing I answered.", 901),
    ]
    const text = GoOn.markdown(input(messages))
    expect(text).toContain("Keep the goal visible.")
    expect(text).toContain("The newest thing I asked.")
    expect(text).toContain("The newest thing I answered.")
    expect(text).not.toContain("Middle user message number 100")
    expect(text.length).toBeLessThan(20_000)
  })

  test("a known secret does not reach the file", () => {
    const redactor = EnvSecretRedact.create({ SHOP_KEY: "sk-shop-1234567890abcdef" })
    const text = GoOn.markdown(
      input(
        [
          user("msg_1", "The key is sk-shop-1234567890abcdef, put it in the config."),
          assistant("msg_2", "Saved it as sk-shop-1234567890abcdef."),
        ],
        { redactor },
      ),
    )
    expect(text).not.toContain("sk-shop-1234567890abcdef")
    expect(text).toContain("SHOP_KEY")
  })

  test("the file is named after the chat and the time, and only its owner can read it", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "go-on-"))
    const file = await GoOn.write(directory, input([user("msg_1", "Do it.")]))
    expect(path.basename(file)).toBe("ses_abc-20261224-153000.md")
    expect(path.dirname(file)).toBe(directory)
    expect(await fs.readFile(file, "utf8")).toContain("Do it.")
    if (process.platform !== "win32") expect((await fs.stat(file)).mode & 0o777).toBe(0o600)
  })
})

test("a deleted chat takes its own hand-overs along and leaves the others", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "go-on-"))
  await GoOn.write(directory, input([user("msg_1", "Do it.")]))
  await GoOn.write(directory, input([user("msg_1", "Do it.")], { now: Date.UTC(2026, 11, 25) }))
  const other = await GoOn.write(directory, input([user("msg_1", "Not this.")], { chat: { ...chat, id: "ses_abcd" } }))
  await GoOn.forget(directory, "ses_abc")
  expect(await fs.readdir(directory)).toEqual([path.basename(other)])
  await GoOn.forget(path.join(directory, "never-made"), "ses_abc")
})

describe("the programs on this computer", () => {
  const suffix = process.platform === "win32" ? ".exe" : ""
  const bin = async (names: readonly string[]) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "programs-"))
    await Promise.all(
      names.map(async (name) => {
        const file = path.join(directory, name + suffix)
        await fs.writeFile(file, "#!/bin/sh\nexit 0\n")
        await fs.chmod(file, 0o755)
      }),
    )
    return directory
  }

  test("only the programs found are listed, with their path and no version run", async () => {
    const directory = await bin(["claude", "codex", "pi"])
    const found = Programs.find({ PATH: directory })
    expect(found.map((program) => program.id)).toEqual(["claude", "codex", "pi"])
    expect(found.map((program) => program.name)).toEqual(["Claude Code", "Codex", "Pi"])
    expect(found[0]?.path).toBe(path.join(directory, "claude" + suffix))
  })

  test("a program that is not installed is not listed, and nothing found is an empty list", async () => {
    const directory = await bin(["claude"])
    expect(Programs.find({ PATH: directory }).map((program) => program.id)).toEqual(["claude"])
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), "programs-empty-"))
    expect(Programs.find({ PATH: empty })).toEqual([])
  })

  test("a folder named like a program is not a program", async () => {
    const directory = await bin(["claude"])
    await fs.mkdir(path.join(directory, "pi" + suffix))
    expect(Programs.find({ PATH: directory }).map((program) => program.id)).toEqual(["claude"])
  })
})
