import { describe, expect, test } from "bun:test"
import { Message, ToolCallPart, ToolResultPart } from "@openrho/ai/effect"
import { PlainModel } from "@openrho/core/session/runner/plain-model"

describe("a model that takes no tools", () => {
  test("reads what tools did before as plain words", () => {
    const messages = PlainModel.withoutTools([
      Message.user("What is in here?"),
      Message.assistant([ToolCallPart.make({ id: "1", name: "read", input: {} })]),
      Message.tool(ToolResultPart.make({ id: "1", name: "read", result: "two files" })),
    ])

    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user"])
    expect(JSON.stringify(messages)).not.toContain("tool-")
    expect(JSON.stringify(messages)).toContain("two files")
  })
})

describe("a tool call written out as text", () => {
  test.each([
    "```tool_code\nread('a.txt')\n```",
    "tool_code\nprint(read())",
    '<tool_call>{"name":"read"}</tool_call>',
    "Let me look.\n<function=read>\n</function>",
    '[TOOL_CALLS][{"name":"read"}]',
  ])("is seen: %s", (text) => expect(PlainModel.spelled(text)).toBe(true))

  test.each([
    "All done.",
    "Write `<tool_call>` around it.",
    "```xml\n<tool_call>{}</tool_call>\n```",
    "The function f(x) = 2x.",
    "Set tool_code to 3.",
  ])("is not seen in an answer about it: %s", (text) => expect(PlainModel.spelled(text)).toBe(false))
})
