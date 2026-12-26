import { expect, test } from "bun:test"
import type { ContextGroupPart } from "@openrho/session-ui/message-part"
import { chatItems, stepsTime } from "./steps-model"

const part = (value: object) => value as ContextGroupPart

const call = (name: string, input: object, state: object = {}, time: object = {}) =>
  part({
    type: "tool",
    id: name,
    name,
    time: { created: 1000, ran: 1000, completed: 5000, ...time },
    state: { status: "completed", input, content: [], metadata: {}, ...state },
  })

const thought = (id: string, extra: object = {}) => part({ type: "reasoning", id, text: "Hm.", ...extra })

const script = (toolCalls: object[], state: object = {}) =>
  call("execute", { code: "…" }, { metadata: { toolCalls }, ...state })

const said = (parts: ContextGroupPart[]) =>
  chatItems(parts).map((item) =>
    item.type === "step"
      ? [item.step.words.verb, item.step.words.target, item.step.outcome]
      : item.type === "thoughts"
        ? item.thoughts.map((value) => value.id)
        : item.type,
  )

test("a script shows as the calls it made, each on its own", () => {
  expect(
    said([
      script([
        { tool: "write", status: "completed", input: { path: "knox.md", content: "a\nb\n" } },
        { tool: "webfetch", status: "completed", input: { url: "https://www.andyfrisella.com/x" } },
      ]),
    ]),
  ).toEqual([
    ["write", "knox.md", "done"],
    ["read", "andyfrisella.com", "done"],
  ])
})

test("a call still running, and the thought being written, are left to the working line", () => {
  expect(
    said([
      thought("one"),
      thought("two"),
      script(
        [
          { tool: "read", status: "completed", input: { path: "a.md" } },
          { tool: "shell", status: "running", input: { command: "npm test" } },
        ],
        { status: "running" },
      ),
      thought("three", { streaming: true }),
    ]),
  ).toEqual([
    ["one", "two"],
    ["read", "a.md", "done"],
  ])
})

test("a failed call says so, and one the person stopped is not a failure", () => {
  const failed = { status: "error", error: { type: "ToolExecutionError", message: "No such file" } }
  const stopped = { status: "error", error: { type: "aborted", message: "Tool execution interrupted" } }
  expect(said([call("read", { path: "a.md" }, failed), call("shell", { command: "npm test" }, stopped)])).toEqual([
    ["read", "a.md", "failed"],
    ["test", "npm test", "stopped"],
  ])
})

test("a step the person or a rule did not allow is not called broken", () => {
  const refused = { status: "error", error: { type: "permission.rejected", message: "Use a command I can read" } }
  expect(said([call("shell", { command: "npm test" }, refused)])).toEqual([["test", "npm test", "refused"]])
})

test("a command that ended with a code, or took too long, does not get the tick of one that worked", () => {
  const shell = (metadata: object) => ({ tool: "shell", status: "completed", input: { command: "ls" }, metadata })

  const steps = (parts: ContextGroupPart[]) =>
    chatItems(parts).flatMap((item) => (item.type === "step" ? [[item.step.outcome, item.step.code]] : []))

  expect(steps([script([shell({ exit: 0 })])])).toEqual([["done", undefined]])
  expect(steps([script([shell({ exit: 3 })])])).toEqual([["code", 3]])
  expect(steps([script([shell({ timeout: true })])])).toEqual([["late", undefined]])
})

test("a script that broke before it called anything is not done", () => {
  const steps = (metadata: object) =>
    chatItems([call("execute", { code: "tools.nothing()" }, { status: "completed", metadata })]).flatMap((item) =>
      item.type === "step" ? [item.step.outcome] : [],
    )

  expect(steps({ toolCalls: [], error: true })).toEqual(["failed"])
  expect(steps({ toolCalls: [] })).toEqual(["done"])
})

test("time is a call's own, or its script's when it made only that one; lines are the file's", () => {
  const write = { tool: "write", status: "completed", input: { path: "knox.md", content: "a\nb\n" } }

  const steps = (parts: ContextGroupPart[]) =>
    chatItems(parts).flatMap((item) => (item.type === "step" ? [[item.step.time, item.step.lines]] : []))

  expect(steps([script([write])])).toEqual([[4000, 2]])
  expect(steps([script([write, { ...write, input: { path: "b.md", content: "" } }])])).toEqual([
    [undefined, 2],
    [undefined, 1],
  ])
})

test("the note about an emptied scratchpad and a file its own line names are not shown twice", () => {
  const file = (path: string) => part({ type: "file", id: path, file: { path }, render: () => null })
  expect(
    said([
      part({ type: "notice", id: "n", notice: "repl-reset", render: () => null }),
      script([{ tool: "write", status: "completed", input: { path: "knox.md", content: "" } }]),
      file("knox.md"),
      file("made-by-a-command.txt"),
    ]),
  ).toEqual([["write", "knox.md", "done"], "other"])
})

test("the fold counts from the first step's start to the last one's end", () => {
  const steps = chatItems([
    call("read", {}, {}, { created: 1000, completed: 2000 }),
    call("grep", {}, {}, { created: 60_000, completed: 73_000 }),
  ]).flatMap((item) => (item.type === "step" ? [item.step] : []))

  expect(stepsTime(steps)).toBe(72_000)
  expect(stepsTime([])).toBeUndefined()
})

test("asked to keep a chat running, the card stays in the chat, called directly or in a script", () => {
  const metadata = { keepRunning: { sessionID: "ses_a" } }
  const item = { type: "keepRunning", sessionID: "ses_a" } as const

  expect(chatItems([call("automation_keep_running", {}, { metadata })])).toEqual([item])
  expect(chatItems([script([{ tool: "automation.keep_running", status: "completed", input: {}, metadata }])])).toEqual([
    item,
  ])
})
