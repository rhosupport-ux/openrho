import { describe, expect, test } from "bun:test"
import { DateTime, Schema } from "effect"
import { Automation } from "../src/automation"
import { changed } from "../src/tool/plugin/automation"

describe("the result of a timer that was just set", () => {
  test("can be recorded, though it never ran and has no end", () => {
    const now = DateTime.makeUnsafe(1_798_091_630_676)

    const result = changed("Created")({
      id: Automation.ID.make("aut_2a69ce85b0014MwmPUAK8hkG7s"),
      name: "Water the plants",
      trigger: { type: "cron", cron: "0 8 * * *", tz: "America/Denver" },
      tz: "America/Denver",
      status: "active",
      nextDueAt: now,
      runCount: 0,
      action: { type: "prompt", prompt: "Remind them", to: { session: "ses_d59631bf1fferCauG1Ij9JOhbY" } },
      time: { created: now, updated: now },
    } as unknown as Automation.Info)

    const metadata = Schema.Record(Schema.String, Schema.Json)
    expect(Schema.is(metadata)(result.metadata)).toBe(true)
    expect(result.metadata.automation).toMatchObject({ name: "Water the plants", status: "active" })
  })
})
