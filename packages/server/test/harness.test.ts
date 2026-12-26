import fs from "node:fs/promises"
import path from "node:path"
import { createHash } from "node:crypto"
import { expect } from "bun:test"
import { Effect } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

// The scan reads the server's own machine home (OPENRHO_TEST_HOME under script/test.ts); refuse to
// touch a real home if this file is ever run outside the test script.
const home = process.env.OPENRHO_TEST_HOME
if (!home) throw new Error("harness.test.ts needs OPENRHO_TEST_HOME (run through packages/core/script/test.ts)")

const CLAUDE_A = "aaaaaaaa-1111-2222-3333-444444444444"
const CLAUDE_B = "bbbbbbbb-1111-2222-3333-444444444444"
const CODEX = "dddddddd-1111-2222-3333-444444444444"

const T_OLD = Date.parse("2026-11-01T10:00:00.000Z")

const claude = (sessionID: string, text: string) =>
  [
    { type: "summary", summary: `Claude chat ${text}`, leafUuid: "a1" },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: sessionID,
      version: "2.0.76",
      type: "user",
      uuid: "u1",
      timestamp: new Date(T_OLD).toISOString(),
      message: { role: "user", content: text },
    },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: sessionID,
      version: "2.0.76",
      type: "assistant",
      uuid: "a1",
      timestamp: new Date(T_OLD).toISOString(),
      requestId: "req_1",
      message: {
        role: "assistant",
        model: "claude-opus-4-5",
        content: [{ type: "text", text: "On it." }],
      },
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n")

const codex = (sessionID: string, ts: string) =>
  [
    {
      timestamp: ts,
      type: "session_meta",
      payload: { id: sessionID, timestamp: ts, cwd: "/work/shop", originator: "codex_cli_rs", model: "gpt-5.2-codex" },
    },
    {
      timestamp: ts,
      type: "user_message",
      payload: { id: "m1", role: "user", content: [{ type: "input_text", text: "Codex chat" }] },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n")

const write = async (rel: string, text: string, mtime: number) => {
  const file = path.join(home, rel)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, text)
  await fs.utimes(file, mtime / 1000, mtime / 1000)
}

/** Content hash of every file under the harness roots: import must never write into another harness's files. */
const snapshot = async (): Promise<Record<string, string>> => {
  const out: Record<string, string> = {}
  const walk = async (dir: string) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else
        out[path.relative(home, full)] = createHash("sha256")
          .update(await fs.readFile(full))
          .digest("hex")
    }
  }
  for (const root of [".claude", ".codex"]) {
    await walk(path.join(home, root)).catch(() => {})
  }
  return out
}

const plant = async (now: number) => {
  await write(
    path.join(".claude", "projects", "-work-shop", `${CLAUDE_A}.jsonl`),
    claude(CLAUDE_A, "First claude chat"),
    T_OLD,
  )
  await write(
    path.join(".claude", "projects", "-work-shop", `${CLAUDE_B}.jsonl`),
    claude(CLAUDE_B, "Second claude chat"),
    T_OLD,
  )
  await write(
    path.join(".codex", "sessions", "2026", "12", "13", `rollout-2026-12-13T09-00-00-${CODEX}.jsonl`),
    codex(CODEX, new Date(now - 30_000).toISOString()),
    now - 30_000,
  )
}

/** rho's own first-run marker, so tests start and leave no offer state behind. */
const markerFile = path.join(home, ".local", "state", "rho", "harness-import.json")

const call = (handler: (request: Request) => Promise<Response>, method: string, url: string, body?: unknown) =>
  Effect.promise(() =>
    handler(
      new Request(`http://openrho.local${url}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
    ),
  )

/** Asserts the status first, so a missing route reads as a plain assertion failure, then decodes `{ data: ... }`. */
const data = (response: Response) =>
  Effect.suspend(() => {
    expect(response.status).toBe(200)
    return Effect.promise(() => response.json())
  })

it.live("serves the harness scan, import and first-run offer over HTTP", () =>
  Effect.gen(function* () {
    yield* Effect.promise(() => fs.rm(markerFile, { force: true }))
    const now = Date.now()
    yield* Effect.promise(() => plant(now))
    const before = yield* Effect.promise(() => snapshot())

    const handler = yield* ServerFetch.make({
      app: { version: "1.0.0", channel: "latest" },
      database: { path: ":memory:" },
      config: { directory: path.join(home, ".config", "openrho"), project: false, claude: false },
      models: { fetch: false },
      fs: { filewatcher: false },
    })

    // Scan: what was found and whether the first-run offer is pending.
    const scanned = yield* data(yield* call(handler, "GET", "/api/experimental/harness/sessions"))
    expect(scanned.data.sessions).toHaveLength(3)
    expect(scanned.data.offer.pending).toBe(true)
    const byHarness = Object.fromEntries(
      scanned.data.sessions.map((entry: Record<string, unknown>) => [entry.harness, entry]),
    )
    expect(byHarness.claude).toMatchObject({ project: "/work/shop", live: false })
    expect(byHarness.codex).toMatchObject({ live: true })

    // Import one, then the rest; unknown ids are a 400.
    const picked = yield* data(
      yield* call(handler, "POST", "/api/experimental/harness/sessions/import", { ids: [`claude:${CLAUDE_B}`] }),
    )
    expect(picked.data.imported.map((entry: { source: { externalID: string } }) => entry.source.externalID)).toEqual([
      CLAUDE_B,
    ])
    expect(picked.data.skipped).toEqual([])
    expect(picked.data.failed).toEqual([])

    const unknown = yield* call(handler, "POST", "/api/experimental/harness/sessions/import", { ids: ["claude:nope"] })
    expect(unknown.status).toBe(400)
    expect(yield* Effect.promise(() => unknown.json())).toMatchObject({
      _tag: "InvalidRequestError",
      message: "Unknown harness session ids: claude:nope",
    })

    const rest = yield* data(yield* call(handler, "POST", "/api/experimental/harness/sessions/import", {}))
    expect(
      rest.data.imported.map((entry: { source: { externalID: string } }) => entry.source.externalID).sort(),
    ).toEqual([CLAUDE_A, CODEX].sort())
    expect(rest.data.skipped.map((entry: { source: { externalID: string } }) => entry.source.externalID)).toEqual([
      CLAUDE_B,
    ])

    // The scanned folders are byte-identical: the HTTP surface only ever reads them.
    const after = yield* Effect.promise(() => snapshot())
    expect(after).toEqual(before)

    // Settle the first-run offer; the scan stops offering.
    const settled = yield* call(handler, "POST", "/api/experimental/harness/offer", { outcome: "dismissed" })
    expect(settled.status).toBe(204)
    const settledScan = yield* data(yield* call(handler, "GET", "/api/experimental/harness/sessions"))
    expect(settledScan.data.offer.pending).toBe(false)

    yield* Effect.promise(() => fs.rm(markerFile, { force: true }))
    yield* Effect.promise(() =>
      Promise.all(
        [
          path.join(".claude", "projects", "-work-shop", `${CLAUDE_A}.jsonl`),
          path.join(".claude", "projects", "-work-shop", `${CLAUDE_B}.jsonl`),
          path.join(".codex", "sessions", "2026", "12", "13", `rollout-2026-12-13T09-00-00-${CODEX}.jsonl`),
        ].map((rel) => fs.rm(path.join(home, rel), { force: true })),
      ),
    )

    // Discovery I/O failures are internal server errors, not invalid import IDs.
    yield* Effect.promise(() => fs.rm(path.join(home, ".claude"), { recursive: true, force: true }))
    yield* Effect.promise(() => fs.mkdir(path.join(home, ".claude"), { recursive: true }))
    yield* Effect.promise(() => fs.writeFile(path.join(home, ".claude", "projects"), "not a directory"))
    const failedScan = yield* call(handler, "GET", "/api/experimental/harness/sessions")
    expect(failedScan.status).toBe(500)
    expect(yield* Effect.promise(() => failedScan.json())).toMatchObject({
      _tag: "UnknownError",
      message: expect.stringContaining("Failed to scan harness sessions:"),
    })
    const failedImport = yield* call(handler, "POST", "/api/experimental/harness/sessions/import", {})
    expect(failedImport.status).toBe(500)
    expect(yield* Effect.promise(() => failedImport.json())).toMatchObject({
      _tag: "UnknownError",
      message: expect.stringContaining("Failed to import harness sessions:"),
    })
    yield* Effect.promise(() => fs.rm(path.join(home, ".claude"), { recursive: true, force: true }))

    // Discovery recovers once the failure is gone: sessions scan again and the offer stays pending.
    yield* Effect.promise(() => plant(now))
    const recovered = yield* data(yield* call(handler, "GET", "/api/experimental/harness/sessions"))
    expect(recovered.data.sessions).toHaveLength(3)
    expect(recovered.data.offer.pending).toBe(true)
  }),
)

it.live("finds the other programs and writes a chat's hand-over into rho's own data folder", () =>
  Effect.gen(function* () {
    yield* Effect.promise(() => fs.rm(markerFile, { force: true }))
    const now = Date.now()
    yield* Effect.promise(() => plant(now))

    const handler = yield* ServerFetch.make({
      app: { version: "1.0.0", channel: "latest" },
      database: { path: ":memory:" },
      config: { directory: path.join(home, ".config", "openrho"), project: false, claude: false },
      models: { fetch: false },
      fs: { filewatcher: false },
    })

    // Programs are found by name: a list of ids, names and paths, and nothing is run to ask a version.
    const found = yield* data(yield* call(handler, "GET", "/api/experimental/harness/programs"))
    expect(Array.isArray(found.data.programs)).toBe(true)
    for (const program of found.data.programs) {
      expect(["claude", "codex", "pi", "kimi", "grok"]).toContain(program.id)
      expect(typeof program.name).toBe("string")
      expect(program.path.length).toBeGreaterThan(0)
    }

    // The hand-over of an imported chat goes into rho's data folder, never into the chat's project.
    const picked = yield* data(
      yield* call(handler, "POST", "/api/experimental/harness/sessions/import", { ids: [`claude:${CLAUDE_A}`] }),
    )
    const sessionID = picked.data.imported[0].sessionID as string
    const written = yield* data(yield* call(handler, "POST", "/api/experimental/harness/handover", { sessionID }))
    const file = written.data.path as string
    expect(file.startsWith(path.join(home, ".local", "share", "rho", "handover"))).toBe(true)
    expect(path.basename(file).startsWith(sessionID)).toBe(true)
    const text = yield* Effect.promise(() => fs.readFile(file, "utf8"))
    expect(text).toContain("First claude chat")
    expect(text).toContain("/work/shop")
    if (process.platform !== "win32") expect((yield* Effect.promise(() => fs.stat(file))).mode & 0o777).toBe(0o600)

    // An unknown chat is a 404, not a file somewhere.
    const unknown = yield* call(handler, "POST", "/api/experimental/harness/handover", { sessionID: "ses_missing" })
    expect(unknown.status).toBe(404)

    // The chat is deleted: its hand-over holds its words, so it goes too.
    expect((yield* call(handler, "DELETE", `/api/session/${sessionID}`)).ok).toBe(true)
    const gone = () =>
      fs.access(file).then(
        () => false,
        () => true,
      )
    for (let tries = 0; tries < 100 && !(yield* Effect.promise(gone)); tries++)
      yield* Effect.promise(() => Bun.sleep(20))
    expect(yield* Effect.promise(gone)).toBe(true)

    yield* Effect.promise(() =>
      fs.rm(path.join(home, ".local", "share", "rho", "handover"), { recursive: true, force: true }),
    )
    yield* Effect.promise(() =>
      Promise.all(
        [
          path.join(".claude", "projects", "-work-shop", `${CLAUDE_A}.jsonl`),
          path.join(".claude", "projects", "-work-shop", `${CLAUDE_B}.jsonl`),
          path.join(".codex", "sessions", "2026", "12", "13", `rollout-2026-12-13T09-00-00-${CODEX}.jsonl`),
        ].map((rel) => fs.rm(path.join(home, rel), { force: true })),
      ),
    )
    yield* Effect.promise(() => fs.rm(markerFile, { force: true }))
  }),
)
