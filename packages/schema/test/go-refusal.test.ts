import { describe, expect, test } from "bun:test"
import { GoRefusal } from "../src/go-refusal.js"

const body = (metadata: unknown) => JSON.stringify({ error: { type: "permission_error", message: "…" }, metadata })

describe("GoRefusal.decode", () => {
  test("reads the standing and when Go resumes", () => {
    expect(
      GoRefusal.decode(body({ workspace: "wrk_go", reason: "paused", resumesAt: "2027-01-10T00:00:00.000Z" })),
    ).toMatchObject({
      workspace: "wrk_go",
      reason: "paused",
      resumesAt: Date.parse("2027-01-10T00:00:00.000Z"),
    })
  })

  test("reads a usage limit's window and plan, and offers no action to open", () => {
    const refusal = GoRefusal.decode(
      body({
        workspace: "wrk_go",
        limitName: "5 hour",
        product: "go",
        action: { kind: "extra_usage", url: "https://example.com/go" },
      }),
    )

    expect(refusal).toMatchObject({ limitName: "5 hour", product: "go" })
    expect(refusal).not.toHaveProperty("action")
  })

  test("drops an unknown or malformed field and keeps the rest", () => {
    const refusal = GoRefusal.decode(body({ workspace: "wrk_go", reason: "later", resumesAt: "soon" }))

    expect(refusal?.workspace).toBe("wrk_go")
    expect(refusal?.reason).toBeUndefined()
    expect(refusal?.resumesAt).toBeUndefined()
  })

  test("ignores bodies without metadata and workspace IDs that aren't one", () => {
    expect(GoRefusal.decode(undefined)).toBeUndefined()
    expect(GoRefusal.decode("not json")).toBeUndefined()
    expect(GoRefusal.decode(JSON.stringify({ error: { message: "nope" } }))).toBeUndefined()
    expect(GoRefusal.decode(body({ workspace: "../../evil" }))?.workspace).toBeUndefined()
  })
})
