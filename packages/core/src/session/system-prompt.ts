export * as SessionSystemPrompt from "./system-prompt.js"

import PROMPT from "./runner/prompt/system.txt"
import RHOBEAR from "./runner/prompt/rhobear.txt"

/** What every model gets: who it is, never claiming an unseen test, and our four sections. */
export { RHOBEAR }

// Our whole prompt opens with who the model is. What follows that in rhobear.txt continues the last list of system.txt.
const [WHO, ...REST] = RHOBEAR.split("\n\n")

export function make(tools: string[]) {
  return render(`${WHO}\n\n${PROMPT}${REST.join("\n\n")}`, tools)
}

/** A model's own prompt in the place of ours. */
export function replace(prompt: string, tools: string[]) {
  return `${render(prompt, tools).trimEnd()}\n\n${RHOBEAR}`
}

export function render(prompt: string, tools: string[]) {
  const instructions: string[] = []
  if (tools.includes("shell")) {
    instructions.push(
      "- Prefer dedicated tools over shell commands; fall back to the shell when a tool cannot do what you need.",
      "- Do not chain shell commands with separators like `echo \"====\";` or `printf '---'`; the output becomes noisy in a way that makes the user's side of the conversation worse.",
    )
  }
  if (tools.includes("write")) {
    instructions.push(
      "- Use the write tool to create files or completely replace their content. Prefer using the edit tool for targeted changes.",
    )
  }
  if (tools.includes("edit")) {
    instructions.push(
      "- Use the edit tool for targeted changes to existing text files. It replaces the exact text in `oldString` with `newString`, and the values must differ. By default, `oldString` must occur exactly once. If it occurs multiple times, include more surrounding context to make it unique or set `replaceAll` to true to replace every occurrence.",
    )
  }
  return prompt.replace("${OPENRHO_TOOL_GUIDANCE}", instructions.join("\n"))
}
