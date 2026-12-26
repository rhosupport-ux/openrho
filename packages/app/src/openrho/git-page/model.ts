import type { VcsGetOutput } from "@openrho/client/promise"
import type { PullRequest } from "@openrho/schema/pull-request"
import type { T } from "../use-t"

/** The branch facts `/api/vcs` gives: the branch, its base, and how far it stands from each. */
export type Branch = VcsGetOutput["data"]["branch"]

/** Red, amber or green for a check, and nothing for one that was skipped. */
const TONES: Record<PullRequest.Check["state"], "red" | "amber" | "green" | undefined> = {
  failed: "red",
  running: "amber",
  passed: "green",
  skipped: undefined,
}

export const checkTone = (state: PullRequest.Check["state"]) => TONES[state]

const ORDER: readonly PullRequest.Check["state"][] = ["failed", "running", "passed", "skipped"]

/** What needs the person first: failed, running, passed, and last what was skipped. */
export const inOrder = <A extends { state: PullRequest.Check["state"] }>(checks: readonly A[]) =>
  checks.toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))

/** What a check stands at, in words, so its colour is never the only thing said. */
export const checkWords = (t: T, state: PullRequest.Check["state"]) => t(`openrho.pulls.check.${state}`)

/** The words "Fix It" puts in the message box: the check, what to do, and its link on a line of its own. */
export const fixWords = (t: T, check: { name: string; link?: string }) =>
  t("openrho.git.fix.words", { name: check.name, link: check.link ?? "" })

/** Puts the words in the message box as typing would. Sending stays the person's own. */
export const fillFix = (composer: { insert(text: string): void }, words: string) => composer.insert(words)

/** How far the branch stands from its base, in the person's words; empty when the provider does not count. */
export function aheadLines(t: T, branch: Branch | undefined, base: string | undefined) {
  if (!branch || branch.ahead === undefined || branch.behind === undefined) return []
  const where = base ?? branch.default

  if (!where) return []

  if (!branch.ahead && !branch.behind) return [t("openrho.git.ahead.same", { where })]

  return [
    branch.ahead ? t.count("openrho.git.ahead", branch.ahead, { where }) : undefined,
    branch.behind ? t.count("openrho.git.behind", branch.behind, { where }) : undefined,
  ].filter((line): line is string => !!line)
}

/** The one line when something is not pushed yet, or nothing when it all is. */
export function notPushed(t: T, branch: Branch | undefined) {
  // A provider that does not count (Mercurial) cannot say what is pushed, so nothing is said.
  if (!branch || branch.ahead === undefined) return undefined

  if (!branch.upstream) return t("openrho.git.notPushed.none")

  if (!branch.unpushed) return undefined

  return t.count("openrho.git.notPushed", branch.unpushed)
}
