import type { ExperimentalGithubPullsOutput } from "@openrho/client/promise"
import { useAgentName } from "./agent-name"
import { useT } from "./use-t"

export type Pull = ExperimentalGithubPullsOutput["items"][number]

/** Who opened a pull request and how its checks stand, in words. */
export function usePullWords() {
  const t = useT()
  const name = useAgentName()

  return {
    by: (row: Pick<Pull, "openedBy" | "author">) => (row.openedBy ? name(row.openedBy.agent) : row.author),
    checks(row: Pick<Pull, "checks">) {
      const checks = row.checks

      if (!checks) return undefined

      if (checks.failed) return { text: t.count("openrho.pulls.failed", checks.failed), tone: "or-bad" }
      const all = checks.passed + checks.running

      return checks.running
        ? { text: t("openrho.pulls.some", { passed: checks.passed, all }), tone: "" }
        : { text: t.count("openrho.pulls.all", all), tone: "or-ok" }
    },
  }
}
