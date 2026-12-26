import { expect, test } from "bun:test"
import type { ConfigFoundProvider, IntegrationInfo } from "@openrho/client/promise"
import { notHere } from "./found"

const file = (id: string): ConfigFoundProvider => ({ id, from: "opencode", models: 1 })
const variable = (name: string): ConfigFoundProvider => ({ id: name, env: name, from: "env", models: 0 })

const reads = (id: string, name: string) =>
  ({ id, name: id, methods: [], connections: [{ type: "env", name }] }) as unknown as IntegrationInfo

test("what is in the list already is not shown twice, and nothing unknown is dropped", () => {
  const found = [
    ...["openai", "llmapi", "modal-glm"].map(file),
    ...["OPENROUTER_API_KEY", "LLMAPI_API_KEY"].map(variable),
  ]

  const listed = [{ id: "llm-api" }, { id: "modal-glm" }, { id: "router", integrationID: "openrouter" }]

  expect(notHere(found, listed, [reads("openrouter", "OPENROUTER_API_KEY")]).map((item) => item.id)).toEqual([
    "openai",
    "llmapi",
    "LLMAPI_API_KEY",
  ])
})
