/** The first-run harness import offer on Home: what the machine's other harnesses left behind. */

/** One found foreign-harness session, as the server's harness scan reports it. */
export interface HarnessSessionSummary {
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

export type HarnessOfferState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly sessions: readonly HarnessSessionSummary[]; readonly error?: string }
  | { readonly status: "importing"; readonly sessions: readonly HarnessSessionSummary[] }
  | { readonly status: "idle" }

export type HarnessOfferEvent =
  /** The scan found sessions while the first-run offer is still pending. */
  | { readonly type: "scan.found"; readonly sessions: readonly HarnessSessionSummary[] }
  /** The offer was already settled or nothing was found. */
  | { readonly type: "scan.empty" }
  /** The scan itself failed; the banner just stays hidden. */
  | { readonly type: "scan.error" }
  | { readonly type: "offer.importAll" }
  | { readonly type: "offer.dismiss" }
  | { readonly type: "import.accepted"; readonly imported: number; readonly skipped: number; readonly failed: number; readonly message: string | undefined }
  | { readonly type: "import.failed"; readonly message: string }
  | { readonly type: "settle.failed"; readonly sessions: readonly HarnessSessionSummary[]; readonly message: string }

export type HarnessOfferEffect =
  | { readonly type: "import"; readonly ids: readonly string[] | undefined }
  | { readonly type: "settle"; readonly outcome: "imported" | "dismissed"; readonly sessions: readonly HarnessSessionSummary[] }

export type HarnessOfferTransition = {
  readonly state: HarnessOfferState
  readonly effects: readonly HarnessOfferEffect[]
}

export const INITIAL_HARNESS_OFFER_STATE: HarnessOfferState = { status: "loading" }

export const transitionHarnessOffer = (state: HarnessOfferState, event: HarnessOfferEvent): HarnessOfferTransition => {
  switch (event.type) {
    case "scan.found": {
      if (state.status !== "loading") return { state, effects: [] }

      return { state: { status: "ready", sessions: event.sessions }, effects: [] }
    }

    case "scan.empty":
    case "scan.error": {
      if (state.status !== "loading") return { state, effects: [] }

      return { state: { status: "idle" }, effects: [] }
    }

    case "offer.importAll": {
      if (state.status !== "ready") return { state, effects: [] }

      return {
        state: { status: "importing", sessions: state.sessions },
        effects: [{ type: "import", ids: undefined }],
      }
    }

    case "offer.dismiss": {
      if (state.status !== "ready") return { state, effects: [] }

      return { state: { status: "idle" }, effects: [{ type: "settle", outcome: "dismissed", sessions: state.sessions }] }
    }

    case "import.accepted": {
      if (state.status !== "importing") return { state, effects: [] }

      if (event.failed > 0)
        return {
          state: {
            status: "ready",
            sessions: state.sessions,
            error: event.message ?? (event.imported > 0 ? "Some sessions could not be imported; you can retry." : "No sessions were imported; please retry."),
          },
          effects: [],
        }

      return { state: { status: "idle" }, effects: [{ type: "settle", outcome: "imported", sessions: state.sessions }] }
    }

    case "import.failed": {
      if (state.status !== "importing") return { state, effects: [] }

      return { state: { status: "ready", sessions: state.sessions, error: event.message }, effects: [] }
    }

    case "settle.failed":
      return { state: { status: "ready", sessions: event.sessions, error: event.message }, effects: [] }
  }
}
