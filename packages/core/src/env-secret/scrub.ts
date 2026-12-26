export * as EnvSecretScrub from "./scrub.js"

import type { ToolHooks } from "@openrho/plugin/effect/tool"
import { Tool } from "../tool.js"
import type { EnvSecretRedact } from "./redact.js"

/** Takes the values a redactor knows out of what a tool answers, before a model or a person sees it. */
export function scrub(event: ToolHooks["execute.after"], redactor: EnvSecretRedact.Redactor) {
  if (!redactor.active) return

  if (event.status === "error") {
    const message = redactor.text(event.error.message)
    const metadata = event.error.metadata === undefined ? undefined : redactor.value(event.error.metadata)
    if (message !== event.error.message || metadata !== event.error.metadata) {
      // The cause is dropped on purpose: a defect's message or stack can hold the raw value.
      event.error = new Tool.Error({
        message,
        ...(metadata === undefined ? {} : { metadata }),
      })
    }
    return
  }

  const content = scrubContent(event.result.content, redactor)
  const output = event.result.output === undefined ? undefined : redactor.value(event.result.output)
  const metadata = event.result.metadata === undefined ? undefined : redactor.value(event.result.metadata)
  if (content !== event.result.content || output !== event.result.output || metadata !== event.result.metadata) {
    event.result = {
      ...(output === undefined ? {} : { output }),
      content,
      ...(metadata === undefined ? {} : { metadata }),
    }
  }
}

function scrubContent(content: Tool.Result["content"], redactor: EnvSecretRedact.Redactor): Tool.Result["content"] {
  if (typeof content === "string") return redactor.text(content)
  if (content === undefined) return undefined
  let changed = false
  const next = content.map((item) => {
    if (item.type !== "text") return item
    const text = redactor.text(item.text)
    if (text === item.text) return item
    changed = true
    return { ...item, text }
  })
  return changed ? next : content
}
