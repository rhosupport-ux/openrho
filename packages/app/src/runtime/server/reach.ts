import type { ServerReach } from "@openrho/plugin/gui"

/** The key prefix of a computer opened through the account's door: `computers:<id>`. */
export const COMPUTERS = "computers:"

const all: ServerReach = Object.freeze({
  terminal: true,
  changes: true,
  worktrees: true,
  shells: true,
  addons: true,
  makers: true,
  settings: true,
})

// A computer answers the chat's routes through the local engine and refuses everything that lives on it with 403
// machine_scope; a view hides those rather than showing a read that failed.
const computer: ServerReach = Object.freeze({
  terminal: false,
  changes: false,
  worktrees: false,
  shells: false,
  addons: false,
  makers: false,
  settings: false,
})

/** What a server can do from this window, by its `ServerConnection` key. The local computer and every server a
 * person or a plugin connected can do all; a computer the account holds can only chat. */
export function reach(key: string): ServerReach {
  return key.startsWith(COMPUTERS) ? computer : all
}
