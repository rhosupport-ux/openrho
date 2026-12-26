import type { ExperimentalHarnessLiveOutput } from "@openrho/client/promise"

export type LiveAgent = ExperimentalHarnessLiveOutput["agents"][number]
export type LivePlan = ExperimentalHarnessLiveOutput["plans"][number]

export const NAMES = { claude: "Claude", codex: "Codex", kimi: "Kimi Code", grok: "Grok Build" } as const

/** Whose chats the engine can bring over. */
export const opens = (agent: LiveAgent) => agent.harness === "claude" || agent.harness === "codex"

const IN_BAR = 3
/** A figure older than this is shown with its time on the page, and never picked for the one line in the bar. */
const OLD_MS = 30 * 60_000

const IN_SIGHT_MS = 6 * 60 * 60_000

/** Nothing to wait for and nothing running. */
export const over = (agent: LiveAgent) =>
  agent.state === "done" || agent.state === "broke-off" || agent.state === "unknown"

/** What needs the person, works or sleeps, and what ended in the last hours; the rest is folded away. */
export function split(agents: readonly LiveAgent[], now: number) {
  const old = (agent: LiveAgent) => over(agent) && now - agent.updatedAt > IN_SIGHT_MS
  return { inSight: agents.filter((agent) => !old(agent)), older: agents.filter(old) }
}

export function barRows(agents: readonly LiveAgent[], now: number) {
  const { inSight } = split(agents, now)
  return { shown: inSight.slice(0, IN_BAR), more: Math.max(0, inSight.length - IN_BAR) }
}

/** A window that started again since it was read has no figure any more. */
export const shownPlans = (plans: readonly LivePlan[], now: number): LivePlan[] =>
  plans.map((plan) => {
    if (plan.resetsAt === undefined || plan.resetsAt > now) return plan
    const { leftPercent: _, ...rest } = plan
    return rest
  })

const usedUp = (plan: LivePlan) => plan.leftPercent === 0

/** Used up first, then the tightest; a window with no figure last. */
export const sortedPlans = (plans: readonly LivePlan[], now: number) =>
  shownPlans(plans, now).sort((a, b) => (a.leftPercent ?? 101) - (b.leftPercent ?? 101))

/** The one plan line the bar has room for. A used-up window stays true until it is fresh again. */
export const planLine = (plans: readonly LivePlan[], now: number) =>
  sortedPlans(plans, now).find(
    (plan) =>
      plan.leftPercent !== undefined && ((usedUp(plan) && plan.resetsAt !== undefined) || now - plan.asOf <= OLD_MS),
  )

export function planName(plan: LivePlan, all: readonly LivePlan[]) {
  const accounts = new Set(all.filter((other) => other.harness === plan.harness).map((other) => other.account))
  const own = plan.account?.replace(/^\./, "")
  return accounts.size > 1 && own ? `${NAMES[plan.harness]}, ${own}` : NAMES[plan.harness]
}

/** Did an agent start asking for the person since the last look? */
export function newlyAsking(before: readonly LiveAgent[] | undefined, after: readonly LiveAgent[]) {
  if (!before) return false
  const quiet = new Set(before.filter((agent) => agent.state !== "needs-you").map((agent) => agent.id))
  return after.some((agent) => agent.state === "needs-you" && quiet.has(agent.id))
}
