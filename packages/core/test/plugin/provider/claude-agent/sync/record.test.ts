import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { SessionRecord } from "@openrho/core/plugin/provider/claude-agent/sync/record"
import { it } from "../../../../lib/effect"
import { TestSessions } from "../lib/sessions"

describe("claude session record", () => {
  it.effect("a chat saved with OpenRho's tool names is not resumed, so it is rebuilt from our own history", () =>
    Effect.gen(function* () {
      const storage = TestSessions.storage()
      storage.data.set("sessions/session-a", { claudeSessionID: "from-2.5.9", history: [{ hash: "a" }] })
      const records = SessionRecord.make(storage)
      expect(yield* records.get("session-a")).toBeUndefined()
      yield* records.set("session-a", { claudeSessionID: "new" })
      expect(yield* records.get("session-a")).toEqual({ claudeSessionID: "new" })
    }),
  )
})
