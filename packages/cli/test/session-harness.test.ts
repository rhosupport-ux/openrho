import { expect, test } from "bun:test"
import { describeSession, planFromAnswer, runOffer } from "../src/commands/handlers/session/harness/shared"
import { harnessAPI } from "../src/commands/handlers/session/harness/api"

const NOW = Date.parse("2026-12-13T09:00:00.000Z")

const claude = {
  harness: "claude" as const,
  id: "claude:c1",
  externalID: "c1",
  file: "/home/u/.claude/projects/-work-shop/c1.jsonl",
  project: "/work/shop",
  title: "Fix the login redirect loop",
  createdAt: NOW - 60_000,
  updatedAt: NOW - 30_000,
  messageCount: 4,
  live: false,
  sizeBytes: 4096,
}

const codex = {
  ...claude,
  harness: "codex" as const,
  id: "codex:d1",
  externalID: "d1",
  title: undefined as string | undefined,
  updatedAt: NOW - 10_000,
  live: true,
}

test("preserves useful server error messages and falls back for invalid error bodies", async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = Object.assign(
      async () =>
        new Response(
          JSON.stringify({ _tag: "InvalidRequestError", message: "Unknown harness session ids: claude:bad" }),
          { status: 400, statusText: "Bad Request" },
        ),
      { preconnect: original.preconnect },
    )
    await expect(harnessAPI({ url: "http://localhost" }).scan()).rejects.toThrow(
      "Harness request failed: 400 Unknown harness session ids: claude:bad",
    )

    globalThis.fetch = Object.assign(async () => new Response("not json", { status: 500, statusText: "" }), {
      preconnect: original.preconnect,
    })
    await expect(harnessAPI({ url: "http://localhost" }).settle("imported")).rejects.toThrow(
      "Harness request failed: 500 Unknown server error",
    )
  } finally {
    globalThis.fetch = original
  }
})

test("describes a found session for the list and the offer", () => {
  expect(describeSession(claude, NOW)).toBe(
    "claude:c1\tclaude\tFix the login redirect loop\t/work/shop\t30s ago\t4 messages",
  )
})

test("falls back to the project for the title and marks live sessions", () => {
  expect(describeSession(codex, NOW)).toBe("codex:d1\tcodex\t/work/shop\t10s ago\t4 messages\tLIVE")
})

test("answers map to an import body and the offer outcome", () => {
  expect(planFromAnswer({ kind: "all" })).toEqual({ body: {}, outcome: "imported" })
  expect(planFromAnswer({ kind: "pick", ids: ["claude:c1"] })).toEqual({
    body: { ids: ["claude:c1"] },
    outcome: "imported",
  })
  expect(planFromAnswer({ kind: "skip" })).toEqual({ body: undefined, outcome: "dismissed" })
})

test("the offer runs only when the scan says it is pending", async () => {
  const asked: number[] = []
  const empty = await runOffer({
    scan: async () => ({ sessions: [], offer: { pending: true } }),
    ask: async (found) => {
      asked.push(found.length)
      return { kind: "all" }
    },
    import_: async () => ({ imported: [], skipped: [], failed: [] }),
    settle: async () => {},
  })
  expect(empty).toEqual({ asked: false })
  expect(asked).toEqual([])

  const settled = await runOffer({
    scan: async () => ({ sessions: [claude], offer: { pending: false } }),
    ask: async () => {
      asked.push(0)
      return { kind: "all" }
    },
    import_: async () => ({ imported: [], skipped: [], failed: [] }),
    settle: async () => {},
  })
  expect(settled).toEqual({ asked: false })
  expect(asked).toEqual([])
})

test("a failed scan never reaches the user and never settles", async () => {
  const settled: string[] = []
  const result = await runOffer({
    scan: async () => {
      throw new Error("offline")
    },
    ask: async () => ({ kind: "all" }),
    import_: async () => ({ imported: [], skipped: [], failed: [] }),
    settle: async (outcome) => {
      settled.push(outcome)
    },
  })
  expect(result).toEqual({ asked: false })
  expect(settled).toEqual([])
})

test("the offer asks once, imports the picked ids and settles", async () => {
  const imports: unknown[] = []
  const settled: string[] = []
  const result = await runOffer({
    scan: async () => ({ sessions: [claude, codex], offer: { pending: true } }),
    ask: async (found) => {
      expect(found).toHaveLength(2)
      return { kind: "pick", ids: ["claude:c1"] }
    },
    import_: async (body) => {
      imports.push(body)
      return { imported: [{ sessionID: "ses_1", source: claude }], skipped: [], failed: [] }
    },
    settle: async (outcome) => {
      settled.push(outcome)
    },
  })
  expect(imports).toEqual([{ ids: ["claude:c1"] }])
  expect(settled).toEqual(["imported"])
  expect(result).toEqual({ asked: true, summary: "Imported 1 session" })
})

test("the summary counts imported, skipped and failed", async () => {
  const summary = await runOffer({
    scan: async () => ({ sessions: [claude, codex], offer: { pending: true } }),
    ask: async () => ({ kind: "all" }),
    import_: async () => ({
      imported: [{ sessionID: "ses_1", source: claude }],
      skipped: [{ source: codex, reason: "already-imported" as const }],
      failed: [],
    }),
    settle: async () => {},
  })
  expect(summary).toEqual({ asked: true, summary: "Imported 1 session, skipped 1" })
})

test("does not settle all-failed or partial imports and reports retry information", async () => {
  const settled: string[] = []
  const io = {
    scan: async () => ({ sessions: [claude], offer: { pending: true } }),
    ask: async () => ({ kind: "all" as const }),
    import_: async () => ({ imported: [], skipped: [], failed: [{ source: claude, error: "denied" }] }),
    settle: async (outcome: "imported" | "dismissed") => {
      settled.push(outcome)
    },
  }
  const failed = await runOffer(io)
  expect(failed.asked).toBe(true)
  expect(failed.summary?.includes("failed 1")).toBe(true)
  expect(failed.summary?.includes(claude.file)).toBe(true)
  expect(failed.summary?.includes("denied")).toBe(true)
  expect(settled).toEqual([])

  const partial = await runOffer({
    ...io,
    import_: async () => ({
      imported: [{ sessionID: "ses_1", source: claude }],
      skipped: [],
      failed: [{ source: claude, error: "denied" }],
    }),
  })
  expect(partial.summary).toContain("Retry next time")
  expect(partial.summary?.includes(claude.file)).toBe(true)
  expect(partial.summary?.includes("denied")).toBe(true)
  expect(settled).toEqual([])
})

test("import and settle rejections remain visible after answering", async () => {
  const base = {
    scan: async () => ({ sessions: [claude], offer: { pending: true } }),
    ask: async () => ({ kind: "all" as const }),
    import_: async () => {
      throw new Error("connection dropped")
    },
    settle: async () => {
      throw new Error("marker denied")
    },
  }
  expect(await runOffer(base)).toMatchObject({ asked: true, summary: expect.stringContaining("connection dropped") })
  const settleFailure = await runOffer({
    ...base,
    import_: async () => ({ imported: [{ sessionID: "ses_1", source: claude }], skipped: [], failed: [] }),
  })
  expect(settleFailure).toMatchObject({ asked: true, summary: expect.stringContaining("marker denied") })
})

test("skipping settles the offer without importing", async () => {
  const imports: unknown[] = []
  const settled: string[] = []
  const result = await runOffer({
    scan: async () => ({ sessions: [claude], offer: { pending: true } }),
    ask: async () => ({ kind: "skip" }),
    import_: async (body) => {
      imports.push(body)
      return { imported: [], skipped: [], failed: [] }
    },
    settle: async (outcome) => {
      settled.push(outcome)
    },
  })
  expect(imports).toEqual([])
  expect(settled).toEqual(["dismissed"])
  expect(result).toEqual({ asked: true, summary: "Skipped" })
})
