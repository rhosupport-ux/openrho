import type { AgentInfo, PermissionRuleset } from "@openrho/client"

/** What a chat may do without asking when another agent started it: look at its own folder, and ask the person. */
const FREE = ["read", "glob", "grep", "question", "skill", "todowrite"]

/**
 * Tools that go around the asking: a schedule carries permissions of its own, and an interrupt reaches the person's own
 * chats.
 */
const NEVER = ["automation*", "*interrupt"]

/**
 * The rules of a chat another agent started. The default agent may do most things without asking, because the person
 * typed the request; here somebody else did. The last matching rule wins, so the agent's own asks and denials come last.
 */
export function askingRules(agent: Pick<AgentInfo, "permissions"> | undefined): PermissionRuleset {
  return [
    { action: "*", resource: "*", effect: "ask" },
    ...FREE.map((action) => ({ action, resource: "*", effect: "allow" as const })),
    ...(agent?.permissions ?? []).filter((rule) => rule.effect !== "allow"),
    ...NEVER.map((action) => ({ action, resource: "*", effect: "deny" as const })),
  ]
}
