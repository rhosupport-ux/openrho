export * as SessionStates from "./state.js"

import { ForYou } from "@openrho/schema/for-you"
import { SessionState } from "@openrho/schema/session-state"
import { DateTime, Effect } from "effect"
import { Automation } from "../automation.js"
import { Job } from "../job.js"
import { Session } from "../session.js"

const millis = (at: DateTime.Utc) => DateTime.toEpochMillis(at)

/** The listed chats, each with what it is doing or why it is quiet. Open questions are the screen's to add. */
export const describe = Effect.fn("SessionStates.describe")(function* (infos: readonly Session.Info[]) {
  const session = yield* Session.Service
  const jobs = yield* Job.Service
  const automations = yield* Automation.Service
  const running = yield* session.active
  const background = yield* jobs.runningBackground
  // Automations may be off in a folder: then nothing here waits for a timer.
  const timers = yield* automations.list().pipe(Effect.orElseSucceed(() => []))
  const now = Date.now()

  return yield* Effect.forEach(infos, (info) =>
    Effect.gen(function* () {
      // The newest few messages say how it ended; a chat at work needs only its newest.
      const newest = yield* session
        .messages({ sessionID: info.id, limit: 6, order: "desc" })
        .pipe(Effect.orElseSucceed(() => []))
      const said = newest.toReversed().map((message) => ({
        type: message.type,
        ...(message.type === "assistant"
          ? {
              content: message.content,
              ...(message.retry ? { retry: { at: millis(message.retry.at), error: message.retry.error } } : {}),
            }
          : {}),
        ...(message.type === "idle"
          ? { outcome: message.outcome, ...(message.error ? { error: message.error } : {}) }
          : {}),
        time: { created: millis(message.time.created) },
      }))
      const wakes = timers.flatMap((item) =>
        item.status === "active" &&
        item.nextDueAt &&
        item.action.type === "prompt" &&
        (item.action.to && "session" in item.action.to ? item.action.to.session : item.sessionID) === info.id
          ? [millis(item.nextDueAt)]
          : [],
      )
      const state = SessionState.of({
        now,
        running: running.has(info.id),
        card: ForYou.waits(info.metadata, info.id),
        jobs: background.flatMap((job) =>
          (job.kind === "subagent" ? job.parentSessionID : job.sessionID) === info.id ? [job.kind] : [],
        ),
        outcome: info.outcome,
        ...(wakes.length ? { nextRun: Math.min(...wakes) } : {}),
        ...SessionState.fromMessages(said),
      })
      return state ? { ...info, state } : info
    }),
  )
})
