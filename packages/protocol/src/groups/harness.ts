import { SessionState } from "@openrho/schema/session-state"
import { Session } from "@openrho/schema/session"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError, SessionNotFoundError, UnknownError } from "../errors.js"

const EXPERIMENTAL = "Experimental: may change without compatibility guarantees."

const annotations = (identifier: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.harness.${identifier}`,
    summary,
    description: `${description} ${EXPERIMENTAL}`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** One found foreign-harness session, as the first-run offer shows it. */
export const HarnessSessionSummary = Schema.Struct({
  /** Which harness the session belongs to. */
  harness: Schema.Literals(["claude", "codex"]),
  /** Stable id, `${harness}:${externalID}`, used to pick sessions for import. */
  id: Schema.String,
  /** The harness's own session id. */
  externalID: Schema.String,
  /** The transcript file, read-only. */
  file: Schema.String,
  /** The project directory the session ran in. */
  project: Schema.String,
  title: Schema.optional(Schema.String),
  createdAt: Schema.optional(Schema.Number).annotate({
    description: "When the session started, in milliseconds.",
  }),
  updatedAt: Schema.Number.annotate({
    description: "The transcript file's last write, in milliseconds.",
  }),
  messageCount: Schema.Int.annotate({
    description: "How many conversational messages the transcript holds.",
  }),
  live: Schema.Boolean.annotate({
    description: "Whether the transcript was written within the live window — an agent working right now.",
  }),
  sizeBytes: Schema.Int,
}).annotate({ identifier: "Harness.SessionSummary" })

/** One agent working, waiting or lately stopped on this computer. */
export const HarnessLiveAgent = Schema.Struct({
  /** Only Claude and Codex chats can be brought over with the import door. */
  harness: Schema.Literals(["claude", "codex", "kimi", "grok"]),
  /** `${harness}:${externalID}`, the id the import door takes. */
  id: Schema.String,
  externalID: Schema.String,
  /** The folder it works in. */
  project: Schema.String,
  /** What it is on now: the tool's own title for the chat, else the person's newest words. */
  title: Schema.optional(Schema.String),
  state: Schema.Literals([...SessionState.Name.literals, "unknown"]),
  reason: Schema.optional(SessionState.Reason),
  until: Schema.optional(Schema.Finite).annotate({
    description: "When the sleep is over, in milliseconds, if known.",
  }),
  pr: Schema.optional(Schema.Struct({ number: Schema.Int, url: Schema.String })).annotate({
    description: "The pull request this chat opened, where the tool wrote it down.",
  }),
  updatedAt: Schema.Number.annotate({ description: "When it last said so, in milliseconds." }),
}).annotate({ identifier: "Harness.LiveAgent" })

/** One other program found on the computer a chat runs on, by name and path. */
export const HarnessProgram = Schema.Struct({
  id: Schema.Literals(["claude", "codex", "pi", "kimi", "grok"]),
  name: Schema.String,
  /** Where the program is on that computer. */
  path: Schema.String,
}).annotate({ identifier: "Harness.Program" })

/** What is left of one window of a plan, as read at `asOf`. */
export const HarnessPlanWindow = Schema.Struct({
  harness: Schema.Literals(["claude", "codex"]),
  account: Schema.optional(Schema.String),
  window: Schema.Literals(["five_hour", "week"]),
  leftPercent: Schema.optional(Schema.Number).annotate({
    description: "Absent when the window started again since it was read.",
  }),
  resetsAt: Schema.optional(Schema.Number),
  asOf: Schema.Number,
}).annotate({ identifier: "Harness.PlanWindow" })

const ImportedEntry = Schema.Struct({
  sessionID: Session.ID,
  source: HarnessSessionSummary,
}).annotate({ identifier: "Harness.Imported" })

const SkippedEntry = Schema.Struct({
  sessionID: Session.ID,
  source: HarnessSessionSummary,
  reason: Schema.Literals(["already-imported"]),
}).annotate({ identifier: "Harness.Skipped" })

const FailedEntry = Schema.Struct({
  source: HarnessSessionSummary,
  error: Schema.String,
}).annotate({ identifier: "Harness.Failed" })

/** Lives in the `server.experimental` group (see `groups/experimental.ts`). */
export const HarnessEndpoints = [
  HttpApiEndpoint.get("harness.scan", "/api/experimental/harness/sessions", {
    error: [UnknownError],
    success: Schema.Struct({
      data: Schema.Struct({
        sessions: Schema.Array(HarnessSessionSummary),
        offer: Schema.Struct({
          pending: Schema.Boolean.annotate({
            description: "Whether the first-run import offer is still unsettled for this machine's user.",
          }),
        }),
      }),
    }),
  }).annotateMerge(
    annotations(
      "scan",
      "Scan foreign harness sessions",
      "List the Claude Code and Codex sessions found on this machine, read-only, newest first, and whether the first-run import offer is pending.",
    ),
  ),
  HttpApiEndpoint.get("harness.live", "/api/experimental/harness/live", {
    error: [UnknownError],
    success: Schema.Struct({
      data: Schema.Struct({
        agents: Schema.Array(HarnessLiveAgent),
        plans: Schema.Array(HarnessPlanWindow),
      }),
    }),
  }).annotateMerge(
    annotations(
      "live",
      "Agents working on this computer",
      "Claude and Codex sessions working, waiting or lately stopped here, and what is left of their plans. Read-only. A first read of a plan arrives on a later call.",
    ),
  ),
  HttpApiEndpoint.post("harness.import", "/api/experimental/harness/sessions/import", {
    payload: Schema.Struct({
      ids: Schema.Array(Schema.String).pipe(Schema.optional).annotate({
        description: "Summary ids to import. Omitted imports everything found.",
      }),
    }),
    success: Schema.Struct({
      data: Schema.Struct({
        imported: Schema.Array(ImportedEntry),
        skipped: Schema.Array(SkippedEntry),
        failed: Schema.Array(FailedEntry),
      }),
    }),
    error: [InvalidRequestError, UnknownError],
  }).annotateMerge(
    annotations(
      "import",
      "Import foreign harness sessions",
      "Copy the picked sessions into rho's own session store as history, marked where they came from. Sessions already imported are skipped, never duplicated.",
    ),
  ),
  HttpApiEndpoint.get("harness.programs", "/api/experimental/harness/programs", {
    error: [UnknownError],
    success: Schema.Struct({
      data: Schema.Struct({
        programs: Schema.Array(HarnessProgram),
      }),
    }),
  }).annotateMerge(
    annotations(
      "programs",
      "Programs on this computer",
      "The other programs a chat can go on in, found by name on this computer, with their path. Nothing is run to ask a version. Read-only.",
    ),
  ),
  HttpApiEndpoint.post("harness.handover", "/api/experimental/harness/handover", {
    payload: Schema.Struct({
      sessionID: Session.ID,
    }),
    success: Schema.Struct({
      data: Schema.Struct({
        path: Schema.String,
      }),
    }),
    error: [SessionNotFoundError, UnknownError],
  }).annotateMerge(
    annotations(
      "handover",
      "Write a chat's hand-over",
      "Write what a chat holds into OpenRho's own data folder, for another program to read, and return its path. Nothing is added to the chat.",
    ),
  ),
  HttpApiEndpoint.post("harness.offer", "/api/experimental/harness/offer", {
    payload: Schema.Struct({
      outcome: Schema.Literals(["imported", "dismissed"]),
    }),
    success: HttpApiSchema.NoContent,
    error: [UnknownError],
  }).annotateMerge(
    annotations(
      "offer",
      "Settle the first-run import offer",
      "Record that the user answered the first-run import offer, so it is not asked again.",
    ),
  ),
  HttpApiEndpoint.post("harness.intake", "/api/experimental/harness/intake", {
    payload: Schema.Struct({
      on: Schema.optional(Schema.Boolean),
      look: Schema.optional(Schema.Boolean),
    }),
    success: Schema.Struct({
      data: Schema.Struct({
        agreed: Schema.Boolean.annotate({ description: "Whether this user answered the import offer with yes." }),
        on: Schema.Boolean,
        lookedAt: Schema.optional(Schema.Number),
        taken: Schema.Number.annotate({ description: "Chats brought over or added to by this call." }),
      }),
    }),
    error: [UnknownError],
  }).annotateMerge(
    annotations(
      "intake",
      "New chats from other tools",
      "How taking in new and grown Claude Code and Codex chats stands; `on` switches it, `look` looks now.",
    ),
  ),
]
