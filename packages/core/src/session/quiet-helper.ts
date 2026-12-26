export * as QuietHelper from "./quiet-helper.js"

import { count, eq, max } from "drizzle-orm"
import { Effect } from "effect"
import type { Database } from "../database/database.js"
import type { Job } from "../job.js"
import { BackgroundResult } from "./background-result.js"
import type { SessionExecution } from "./execution.js"
import { SessionInbox } from "./inbox.js"
import { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"
import { SessionPartTable, SessionMessageTable } from "./sql.js"
import { SubagentCompletion } from "./subagent-completion.js"

/** So long without a new step, a helper may be stuck. The chat that sent it decides; nothing is stopped by itself. */
export const QUIET_MINUTES = 10

type Recovery = Extract<Job.Recovery, { kind: "subagent" }>

const text = (recovery: Recovery) =>
  BackgroundResult.render(
    `kind="subagent" sessionID="${recovery.childSessionID}" state="quiet" description="${SubagentCompletion.clean(recovery.description)}"`,
    [
      `This subagent is still running, but nothing new has come from it for ${QUIET_MINUTES} minutes.`,
      "It may be busy with something long, waiting for the user's answer, or stuck. Read its last messages (tools.openrho.session.message) before you decide.",
      "If it is stuck, stop it (tools.openrho.session.interrupt) and send it a better instruction, or do the work another way. If it is fine, leave it alone and go on.",
      "You hear about it again only after it has moved and gone quiet once more.",
    ].join("\n"),
  )

/** Runs beside a helper and never ends by itself: wakes the chat that sent it when the helper goes quiet. */
export const watch = (
  deps: {
    readonly db: Database.Interface["db"]
    readonly inbox: Pick<SessionInbox.Interface, "admit">
    readonly execution: Pick<SessionExecution.Interface, "wake">
  },
  recovery: Recovery,
) =>
  Effect.gen(function* () {
    let before = yield* mark(deps.db, recovery.childSessionID)
    let quiet = 0
    while (true) {
      yield* Effect.sleep("1 minute")
      const now = yield* mark(deps.db, recovery.childSessionID)
      quiet = now === before ? quiet + 1 : 0
      before = now
      if (quiet !== QUIET_MINUTES) continue
      yield* deps.inbox.admit({
        id: SessionMessage.ID.create(),
        sessionID: recovery.parentSessionID,
        item: {
          type: "synthetic",
          payload: SessionInbox.SyntheticPayload.make({
            text: text(recovery),
            description: `No news from a subagent for ${QUIET_MINUTES} minutes: ${recovery.description}`,
            metadata: { source: "subagent", childID: recovery.childSessionID, agent: recovery.agent, state: "quiet" },
          }),
          delivery: "steer",
        },
      })
      yield* deps.execution.wake(recovery.parentSessionID)
    }
  }).pipe(
    // The helper's own work never ends because the look at it failed.
    Effect.catchCause((cause) => Effect.logWarning("Could not watch a subagent", cause)),
    Effect.andThen(Effect.never),
  )

/** Changes whenever the helper says or does something new. */
const mark = Effect.fnUntraced(function* (db: Database.Interface["db"], sessionID: SessionSchema.ID) {
  const messages = yield* db
    .select({ rows: count(), latest: max(SessionMessageTable.time_updated) })
    .from(SessionMessageTable)
    .where(eq(SessionMessageTable.session_id, sessionID))
    .get()
    .pipe(Effect.orDie)
  const parts = yield* db
    .select({ rows: count(), latest: max(SessionPartTable.time_updated) })
    .from(SessionPartTable)
    .where(eq(SessionPartTable.session_id, sessionID))
    .get()
    .pipe(Effect.orDie)
  return [messages?.rows, messages?.latest, parts?.rows, parts?.latest].join(" ")
})
