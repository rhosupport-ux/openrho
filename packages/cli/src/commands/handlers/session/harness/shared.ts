import { EOL } from "node:os"

/** One found foreign-harness session, as the server's harness scan reports it. */
export interface HarnessSummary {
  readonly harness: "claude" | "codex"
  readonly id: string
  readonly externalID: string
  readonly file: string
  readonly project: string
  readonly title?: string
  readonly createdAt?: number
  readonly updatedAt: number
  readonly messageCount: number
  readonly live: boolean
  readonly sizeBytes: number
}

export interface HarnessScan {
  readonly sessions: readonly HarnessSummary[]
  readonly offer: { readonly pending: boolean }
}

export interface ImportReport {
  readonly imported: readonly { readonly sessionID: string; readonly source: HarnessSummary }[]
  readonly skipped: readonly { readonly source: HarnessSummary; readonly reason: "already-imported" }[]
  readonly failed: readonly { readonly source: HarnessSummary; readonly error: string }[]
}

export type Answer =
  | { readonly kind: "all" }
  | { readonly kind: "pick"; readonly ids: readonly string[] }
  | { readonly kind: "skip" }

/** What the answer means for the import endpoint and the offer marker. */
export const planFromAnswer = (
  answer: Answer,
): {
  body?: { readonly ids?: readonly string[] }
  outcome: "imported" | "dismissed"
} => {
  if (answer.kind === "skip") return { outcome: "dismissed" }
  if (answer.kind === "pick") return { body: { ids: [...answer.ids] }, outcome: "imported" }
  return { body: {}, outcome: "imported" }
}

/** How long ago `at` was, for a list line. */
export const relativeTime = (at: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(at).toISOString().slice(0, 10)
}

/** One line for the list command and the first-run offer: harness, title, project, last active, messages, LIVE. */
export const describeSession = (session: HarnessSummary, now: number): string => {
  const title = session.title ?? session.project
  const columns = [
    session.id,
    session.harness,
    title,
    ...(session.title && session.title !== session.project ? [session.project] : []),
    relativeTime(session.updatedAt, now),
    `${session.messageCount} ${session.messageCount === 1 ? "message" : "messages"}`,
    ...(session.live ? ["LIVE"] : []),
  ]
  return columns.join("\t")
}

const summarise = (report: ImportReport): string => {
  const count = report.imported.length
  const parts = [
    count > 0 ? `Imported ${count} ${count === 1 ? "session" : "sessions"}` : undefined,
    report.skipped.length > 0 ? `skipped ${report.skipped.length}` : undefined,
    report.failed.length > 0 ? `failed ${report.failed.length}` : undefined,
  ].filter((part) => part !== undefined)
  return parts.join(", ") || "Nothing imported"
}

export interface OfferIO {
  readonly scan: () => Promise<HarnessScan>
  /** Asked only when the scan says the offer is pending; may reject when the user cancels. */
  readonly ask: (found: readonly HarnessSummary[]) => Promise<Answer>
  readonly import_: (body: { readonly ids?: readonly string[] }) => Promise<ImportReport>
  readonly settle: (outcome: "imported" | "dismissed") => Promise<void>
}

/**
 * The first-run offer. The machine's server scans its own home, so a failed scan or a cancelled
 * prompt just leaves the offer pending for the next interactive run — never breaks the start.
 */
export const runOffer = async (io: OfferIO): Promise<{ asked: boolean; summary?: string }> => {
  let scan: HarnessScan
  try {
    scan = await io.scan()
  } catch {
    return { asked: false }
  }
  if (!scan.offer.pending || scan.sessions.length === 0) return { asked: false }

  let answer: Answer
  try {
    answer = await io.ask(scan.sessions)
  } catch {
    return { asked: false }
  }
  const plan = planFromAnswer(answer)
  if (plan.body === undefined) {
    try {
      await io.settle(plan.outcome)
      return { asked: true, summary: "Skipped" }
    } catch {
      return { asked: true, summary: "Skipped, but the offer could not be saved; it may appear again." }
    }
  }

  let report: ImportReport
  try {
    report = await io.import_(plan.body)
  } catch (error) {
    return {
      asked: true,
      summary: `Import failed: ${error instanceof Error ? error.message : String(error)}. Retry next time.`,
    }
  }
  const summary = summarise(report)
  if (report.failed.length > 0) {
    const failures = report.failed
      .map(({ source, error }) => `${source.file}: ${error.length > 240 ? `${error.slice(0, 237)}...` : error}`)
      .join(EOL)
    return { asked: true, summary: `${summary}.${EOL}${failures}${EOL}Retry next time to import failed sessions.` }
  }
  try {
    await io.settle(plan.outcome)
    return { asked: true, summary }
  } catch (error) {
    return {
      asked: true,
      summary: `${summary}; the offer could not be saved: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

/** The same lines the offer shows, for `rho session harness list`. */
export const formatList = (sessions: readonly HarnessSummary[], now: number): string =>
  sessions.map((session) => describeSession(session, now)).join(EOL) + EOL
