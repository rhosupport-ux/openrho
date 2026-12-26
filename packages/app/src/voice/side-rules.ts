import type { PermissionRuleset } from "@openrho/client/promise"

/** The only actions a side chat may take: it looks, it never changes. */
export const READS = ["read", "glob", "grep", "websearch", "external_directory"] as const

/** The two ways from a side chat to the chat it stands beside. The server lets only the person's own words through. */
export const TO_MAIN = ["tell_main_chat", "stop_main_chat"] as const

/**
 * Everything is refused, also what a connector brings and what nobody has thought of yet. Then each rule the person
 * has for a reading action counts again, in their order, so nothing they closed is opened. What asks first is refused:
 * a side chat stands where nobody sees its question.
 */
export function sideRules(...own: PermissionRuleset[]): PermissionRuleset {
  return [
    { action: "*", resource: "*", effect: "deny" },
    ...own.flat().flatMap((rule) =>
      READS.filter((action) => covers(rule.action, action)).map((action) => ({
        action,
        resource: rule.resource,
        effect: rule.effect === "allow" ? ("allow" as const) : ("deny" as const),
      })),
    ),
    ...TO_MAIN.map((action) => ({ action, resource: "*", effect: "allow" as const })),
  ]
}

/** `*` and `?` as the server reads them in a rule's action. */
function covers(pattern: string, action: string) {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")

  return new RegExp(`^${source}$`, "s").test(action)
}
