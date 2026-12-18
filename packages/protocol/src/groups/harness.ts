import { Session } from "@opencode/schema/session"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError, UnknownError } from "../errors.js"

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

const ImportedEntry = Schema.Struct({
  sessionID: Session.ID,
  source: HarnessSessionSummary,
}).annotate({ identifier: "Harness.Imported" })

const SkippedEntry = Schema.Struct({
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
]
