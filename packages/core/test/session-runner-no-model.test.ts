import { expect, test } from "bun:test"
import { SessionRunnerModel } from "@openrho/core/session/runner/model"
import { SessionSchema } from "@openrho/core/session/schema"

// The first thing a new person can see: a job with nothing connected must say what to do next.
test("a chat with no model says how to connect one", () => {
  const error = new SessionRunnerModel.ModelNotSelectedError({ sessionID: SessionSchema.ID.make("ses_new") })

  expect(error.message).toContain("rho auth login")
  expect(error.message).not.toContain("ses_new")
})
