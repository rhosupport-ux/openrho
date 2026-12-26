export * as Programs from "./programs.js"

import { which } from "../../util/which.js"

/** The programs a chat can go on in. Their own sign-in is used; nothing of ours runs. */
export type ID = "claude" | "codex" | "pi" | "kimi" | "grok"

export interface Program {
  readonly id: ID
  readonly name: string
  readonly path: string
}

/** In the order a person meets them. The command is what `which` looks for, never a shell string. */
export const ALL: ReadonlyArray<{ readonly id: ID; readonly name: string; readonly command: string }> = [
  { id: "claude", name: "Claude Code", command: "claude" },
  { id: "codex", name: "Codex", command: "codex" },
  { id: "pi", name: "Pi", command: "pi" },
  { id: "kimi", name: "Kimi Code", command: "kimi" },
  { id: "grok", name: "Grok Build", command: "grok" },
]

/** The ones installed here, with the path found on this computer. Nothing is run to ask a version. */
export function find(env: NodeJS.ProcessEnv = process.env): Program[] {
  return ALL.flatMap((program) => {
    const found = which(program.command, env)
    return found ? [{ id: program.id, name: program.name, path: found }] : []
  })
}
