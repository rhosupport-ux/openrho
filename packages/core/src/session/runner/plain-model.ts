export * as PlainModel from "./plain-model.js"

import { Message, type LLMRequest } from "@openrho/ai/effect"

type Messages = LLMRequest["messages"]

/** For a model that takes no tools: what was done with tools before it came stays in the chat as plain words. */
export const withoutTools = (messages: Messages): Messages =>
  messages.flatMap((message) => {
    if (!message.content.some((part) => part.type === "tool-call" || part.type === "tool-result")) return [message]
    const content = message.content.flatMap((part) => {
      if (part.type === "tool-call") return [{ type: "text" as const, text: `(Used ${part.name}.)` }]
      if (part.type !== "tool-result") return [part]
      const said =
        part.result.type === "content"
          ? part.result.value.flatMap((item) => (item.type === "text" ? [item.text] : [])).join("\n")
          : typeof part.result.value === "string"
            ? part.result.value
            : JSON.stringify(part.result.value)
      return [{ type: "text" as const, text: `(${part.name} answered:)\n${said}` }]
    })
    return [Message.make({ ...message, role: message.role === "tool" ? "user" : message.role, content })]
  })

const SPELLED =
  /<tool_call>|<\/tool_call>|<function(?:=|\s+name=|_calls?>)|<\/function>|\[TOOL_CALLS\]|<\|python_tag\|>|<\|tool_calls?_\w+\|>|<｜tool▁calls?▁\w+｜>|(?:^|\n)(?:```)?tool_code\b/

/** The answer writes a tool call out as text: the model wanted a tool and its server does not pass such calls on. */
export function spelled(text: string) {
  // An answer that explains such marks shows them as code.
  const said = text.replace(/```(?!tool_code)[\s\S]*?(?:```|$)|`[^`\n]+`/g, "")
  return SPELLED.test(said)
}
