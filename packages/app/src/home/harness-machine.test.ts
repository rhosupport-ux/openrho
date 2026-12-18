import { describe, expect, test } from "bun:test"
import {
  INITIAL_HARNESS_OFFER_STATE,
  transitionHarnessOffer,
  type HarnessOfferEffect,
  type HarnessOfferEvent,
  type HarnessOfferState,
} from "./harness-machine"

const CLAUDE = {
  harness: "claude" as const,
  id: "claude:c1",
  externalID: "c1",
  file: "/home/u/.claude/projects/-work-shop/c1.jsonl",
  project: "/work/shop",
  title: "Fix the login redirect loop",
  createdAt: 1,
  updatedAt: 2,
  messageCount: 4,
  live: false,
  sizeBytes: 4096,
}

const replay = (events: HarnessOfferEvent[], state: HarnessOfferState = INITIAL_HARNESS_OFFER_STATE) =>
  events.reduce<{ state: HarnessOfferState; effects: readonly HarnessOfferEffect[] }>(
    (step, event) => transitionHarnessOffer(step.state, event),
    { state, effects: [] },
  )

describe("harness offer machine", () => {
  test("shows the offer when the scan found sessions and the offer is pending", () => {
    const { state, effects } = replay([{ type: "scan.found", sessions: [CLAUDE] }])
    expect(state).toEqual({ status: "ready", sessions: [CLAUDE] })
    expect(effects).toEqual([])
  })

  test("a settled offer, an empty scan or a failed scan all go idle", () => {
    for (const event of [{ type: "scan.empty" }, { type: "scan.error" }] as const) {
      const { state, effects } = replay([event])
      expect(state).toEqual({ status: "idle" })
      expect(effects).toEqual([])
    }
  })

  test("importing all asks the server and settles only once the import answers", () => {
    const asked = replay([{ type: "scan.found", sessions: [CLAUDE] }, { type: "offer.importAll" }])
    expect(asked.state).toEqual({ status: "importing", sessions: [CLAUDE] })
    expect(asked.effects).toEqual([{ type: "import", ids: undefined }])

    const settled = replay([{ type: "import.accepted", imported: 1, skipped: 0, failed: 0, message: undefined }], asked.state)
    expect(settled.state).toEqual({ status: "idle" })
    expect(settled.effects).toEqual([{ type: "settle", outcome: "imported", sessions: [CLAUDE] }])

    const failed = replay([{ type: "import.accepted", imported: 0, skipped: 0, failed: 1, message: undefined }], asked.state)
    expect(failed.state).toMatchObject({ status: "ready", sessions: [CLAUDE], error: expect.any(String) })
    expect(failed.effects).toEqual([])

    const partial = replay([{ type: "import.accepted", imported: 1, skipped: 0, failed: 1, message: undefined }], asked.state)
    expect(partial.state).toMatchObject({ status: "ready", sessions: [CLAUDE], error: expect.any(String) })
    expect(partial.effects).toEqual([])
  })

  test("a failed import returns to the offer so it can be retried, without settling", () => {
    const asked = replay([{ type: "scan.found", sessions: [CLAUDE] }, { type: "offer.importAll" }])
    const retried = replay([{ type: "import.failed", message: "network failed" }], asked.state)
    expect(retried.state).toEqual({ status: "ready", sessions: [CLAUDE], error: "network failed" })
    expect(retried.effects).toEqual([])
  })

  test("a rejected settle restores a retryable banner with an error", () => {
    const { state, effects } = replay([
      { type: "scan.found", sessions: [CLAUDE] },
      { type: "offer.importAll" },
      { type: "settle.failed", sessions: [CLAUDE], message: "marker write failed" },
    ])

    expect(state).toEqual({ status: "ready", sessions: [CLAUDE], error: "marker write failed" })
    expect(effects).toEqual([])
  })

  test("dismissing goes idle at once and settles as dismissed", () => {
    const { state, effects } = replay([{ type: "scan.found", sessions: [CLAUDE] }, { type: "offer.dismiss" }])
    expect(state).toEqual({ status: "idle" })
    expect(effects).toEqual([{ type: "settle", outcome: "dismissed", sessions: [CLAUDE] }])
  })

  test("idle ignores offer events", () => {
    const { state, effects } = replay([{ type: "scan.empty" }, { type: "offer.importAll" }, { type: "offer.dismiss" }])
    expect(state).toEqual({ status: "idle" })
    expect(effects).toEqual([])
  })
})
