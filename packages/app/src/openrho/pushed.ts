import { createSignal } from "solid-js"
import type { VcsPushedOutput } from "@openrho/client/promise"
import { useServerSDK, type ServerSDK } from "@/runtime/server/client"
import type { Pull } from "./pull-words"
import { pullsAt } from "./pulls"

export type PushedBranch = VcsPushedOutput["items"][number]

/** What a branch or pull request stands at, for one sign. */
export type PullSign =
  | "conflict"
  | "pushed"
  | "draft"
  | "open"
  | "running"
  | "failed"
  | "changes"
  | "ready"
  | "merged"
  | "closed"
  | "live"

const kept = new Map<
  string,
  { items: PushedBranch[]; access: Map<string, VcsPushedOutput["access"]>; here: Map<string, PushedBranch | null> }
>()

const [said, setSaid] = createSignal(0)

const at = (scope: string) => kept.get(scope) ?? { items: [], access: new Map(), here: new Map() }

/** One sign: what is over says so first; then a conflict, checks that failed, changes asked for, reviewed, open. */
export const signOf = (pull: Pull | PushedBranch["pull"] | undefined, live?: string | null): PullSign => {
  if (!pull) return "pushed"

  if (pull.state === "merged") return live === null || live === undefined ? "merged" : "live"

  if (pull.state === "closed") return "closed"

  if (pull.conflict) return "conflict"

  if (pull.state === "draft") return "draft"

  if (pull.checks?.failed) return "failed"

  if (pull.review === "changes_requested") return "changes"

  if (pull.checks?.running) return "running"

  return pull.review === "approved" ? "ready" : "open"
}

/** The newest branch or pull request of a chat, as the list of chats shows it. */
export function chatSign(scope: string, sessionID: string) {
  said()
  const pulls = pullsAt(scope)
  const own = at(scope).items.find((item) => item.sessionID === sessionID)

  if (own) {
    const now = pulls.find((pull) => pull.url === own.pull?.url) ?? own.pull

    return { sign: signOf(now, own.live), number: now?.number }
  }

  const opened = pulls.find((pull) => pull.openedBy?.sessionID === sessionID)

  return opened && { sign: signOf(opened), number: opened.number }
}

export async function lookAtPushed(sdk: Pick<ServerSDK, "scope" | "api">, sessionID?: string) {
  const found = await sdk.api.vcs.pushed({ sessionID }).catch(() => undefined)

  if (!found) return
  const before = at(sdk.scope)
  const rest = sessionID ? before.items.filter((item) => item.sessionID !== sessionID) : []

  if (sessionID) {
    before.access.set(sessionID, found.access)
    before.here.set(sessionID, found.here)
  }

  kept.set(sdk.scope, {
    items: [...found.items, ...rest].toSorted((a, b) => b.at - a.at),
    access: before.access,
    here: before.here,
  })
  setSaid(said() + 1)
}

/** The branches a chat's agent pushed, and what became of them. */
export function usePushed(sessionID: () => string) {
  const sdk = useServerSDK()

  return {
    look: () => lookAtPushed(sdk, sessionID()),
    access: () => {
      said()

      return at(sdk.scope).access.get(sessionID())
    },
    /** The branch the chat's folder is on, when the chat did not push it itself. */
    here: () => {
      said()

      return at(sdk.scope).here.get(sessionID())
    },
    items: () => {
      said()

      return at(sdk.scope).items.filter((item) => item.sessionID === sessionID())
    },
    async open(item: PushedBranch, draft: boolean) {
      await sdk.api.vcs.openPullRequest({ sessionID: item.sessionID, repo: item.repo, branch: item.branch, draft })
      await lookAtPushed(sdk, sessionID())
    },
  }
}
