import { expect, test } from "bun:test"
import { agentPurpose, pageAgents } from "./agents"
import type { T } from "../use-t"

const t: T = Object.assign((key: string) => key, { count: (key: string) => key })

test("the chat agent is one of ours, not one of the person's own", () => {
  expect(agentPurpose(t, "chat")).toBeDefined()
})

test("the chat agent is not listed among the page's agents", () => {
  const listed = pageAgents([{ id: "build" }, { id: "chat" }, { id: "duke" }, { id: "helper", hidden: true }])

  expect(listed.map((agent) => agent.id)).toEqual(["build", "duke"])
})
