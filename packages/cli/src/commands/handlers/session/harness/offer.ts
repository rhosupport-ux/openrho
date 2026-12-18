import { isCancel, log, multiselect, select } from "@clack/prompts"
import color from "picocolors"
import type { Resolved } from "../../../../services/server-connection"
import { harnessAPI } from "./api"
import { describeSession, runOffer, type Answer, type HarnessSummary } from "./shared"

const cancelled = Symbol("harness-offer-cancelled")

/** The interactive first-run ask: import all, pick some, or skip. */
const ask = async (found: readonly HarnessSummary[]): Promise<Answer> => {
  const harnesses = new Set(found.map((session) => session.harness))
  const names = harnesses.has("claude") && harnesses.has("codex")
    ? "Claude Code and Codex"
    : harnesses.has("claude")
      ? "Claude Code"
      : "Codex"
  const live = found.filter((session) => session.live).length

  const choice = await select({
    message: [
      `Found ${found.length} ${found.length === 1 ? "session" : "sessions"} from ${names} on this machine`,
      live > 0 ? ` (${live} live right now)` : "",
      ". Import their history into rho?",
    ].join(""),
    options: [
      { value: "all", label: "Import all", hint: "copy every session below into rho's history" },
      { value: "pick", label: "Choose sessions", hint: "pick which ones to import" },
      { value: "skip", label: "Skip", hint: "leave them alone; rho will not ask again" },
    ],
  })
  if (isCancel(choice)) throw cancelled
  if (choice === "skip") return { kind: "skip" }

  if (choice === "all") return { kind: "all" }

  const picked = await multiselect({
    message: "Which sessions should rho import?",
    options: found.map((session) => ({
      value: session.id,
      label: describeSession(session, Date.now()),
    })),
    required: true,
  })
  if (isCancel(picked)) throw cancelled
  return { kind: "pick", ids: picked }
}

/**
 * The first-run offer, before the TUI starts: what the machine's other harnesses left behind,
 * offered once per home. Never fails the start — a refused scan or a cancelled prompt leaves
 * the offer pending.
 */
export const offerFirstRun = async (server: Resolved): Promise<{ asked: boolean; summary?: string }> => {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return { asked: false }
  const api = harnessAPI(server.endpoint)
  const result = await runOffer({ ...api, ask })
  if (result.asked && result.summary) log.info(color.dim(result.summary))
  return result
}
