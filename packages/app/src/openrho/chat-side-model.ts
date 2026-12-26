import type { Fields } from "@openrho/schema/rho-profile"

/** The two sides of the app: plain chat, or the Code side that builds things. */
export type Side = "chat" | "code"

/** The agent the engine runs a chat with. Every chat of the Chat side is this one, and no other side uses it. */
export const CHAT_AGENT = "chat"

/** An answer to "What do you do?", as the first minute stores it. */
type Role = Fields["role"]

/**
 * The side a person lands on before they ever choose: somebody who writes code, or who already had chats before this
 * version, was working already and keeps the Code side; everybody else starts in Chat.
 */
export function firstSide(input: { role?: Role; workedBefore: boolean }): Side {
  if (input.role === "developer" || input.workedBefore) return "code"

  return "chat"
}

/** The same while it is still being found out: undefined as long as an answer is missing and there is time. */
export function startSide(input: { role?: Role; workedBefore?: boolean; late: boolean }): Side | undefined {
  if (input.role === "developer" || input.workedBefore) return "code"

  if (input.role !== undefined && input.workedBefore === false)
    return firstSide({ role: input.role, workedBefore: false })

  // Nobody who worked here before may find their chats gone because the engine was slow.
  return input.late ? "code" : undefined
}

/** Somebody starts in Chat and only then says they write code, in the first minute: their side is Code. */
export function turnsToCode(input: { now?: Role; before?: Role; side?: Side; workedBefore?: boolean }) {
  return input.now === "developer" && input.before === null && input.side === "chat" && input.workedBefore === false
}

/** The side a chat belongs to, from the agent that runs it. */
export function sideOf(agent: string | undefined): Side {
  return agent === CHAT_AGENT ? "chat" : "code"
}

/** The chat a side goes back to: the one left open there, unless it was put away or is gone. */
export function backTo<Left extends { readonly sessionId: string }>(
  left: Left | undefined,
  chat: (left: Left) => { readonly agent?: string; readonly time: { readonly archived?: number } } | undefined,
  side: Side,
): Left | undefined {
  const now = left && chat(left)

  return now && now.time.archived === undefined && sideOf(now.agent) === side ? left : undefined
}

/**
 * Where a Chat chat keeps its folder: `<home>/OpenRho/Chats/<YYYY-MM-DD>-<8 letters or digits>`, joined the way the
 * home path is written, so a Windows path keeps its backslashes.
 */
export function chatFolder(home: string, when: Date, id: string) {
  const separator = home.includes("\\") ? "\\" : "/"

  return [home.replace(/[\\/]+$/, ""), "OpenRho", "Chats", chatName(when, id)].join(separator)
}

/** The folder's own name: the day it started and eight letters or digits, so it sorts by day and never repeats. */
export function chatName(when: Date, id: string) {
  return `${day(when)}-${eight(id)}`
}

/** A chat's own folder, known by its place and name: where one chat runs, never a project or where new work starts. */
export function isChatFolder(directory: string) {
  return /[\\/]OpenRho[\\/]Chats[\\/]\d{4}-\d{2}-\d{2}-[a-z0-9]{8}[\\/]*$/i.test(directory)
}

function day(when: Date) {
  const month = String(when.getMonth() + 1).padStart(2, "0")
  const date = String(when.getDate()).padStart(2, "0")

  return `${when.getFullYear()}-${month}-${date}`
}

function eight(id: string) {
  return id
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .padEnd(8, "0")
    .slice(0, 8)
}

/** OpenRho's own agents, which do the work of Code. */
const OURS = new Set([CHAT_AGENT, "build", "plan", "general", "explore"])

/** The agents the person made and can talk to. */
export const ownAgents = <A extends { readonly id: string; readonly mode: string; readonly hidden?: boolean }>(
  agents: readonly A[],
) => agents.filter((agent) => agent.mode !== "subagent" && !agent.hidden && !OURS.has(agent.id))

/** Where the engine reads whom a chat is with (core/rho/chat.ts, `TALKS_TO`). */
export const TALKS_TO = "chatAgent"

export const talksTo = (metadata: Readonly<Record<string, unknown>> | undefined) => {
  const id = metadata?.[TALKS_TO]

  return typeof id === "string" ? id : undefined
}

/**
 * The models a chat of Chat may start on, first come first: the one set for the agent of the person's own, then the one
 * last picked in a chat with it, then the one last picked with Rho.
 */
export function chatModels<Model>(
  own: { readonly name: string; readonly model?: Model } | undefined,
  last: (agent?: string) => Model | undefined,
) {
  return own ? [own.model, last(own.name), last()] : [last()]
}
