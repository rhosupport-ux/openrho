import { describe, expect, test } from "bun:test"
import { pickCallBrain, type BrainModel } from "./brain"

const model = (provider: string, id: string, toolcall = true): BrainModel => ({
  id,
  name: id,
  provider: { id: provider },
  capabilities: { toolcall, input: { text: true } },
})

const local = (provider: string) => provider === "ollama"

describe("the model a call thinks with", () => {
  const ours = model("rhobear", "glm-flash")
  const theirs = model("deepinfra", "gemma")
  const small = model("ollama", "qwen3-1.7b")

  test("is the person's own choice while it is there, else ours, else one on this computer", () => {
    const chosen = { providerID: "deepinfra", modelID: "gemma" }

    expect(pickCallBrain([ours, theirs], { chosen, local })).toEqual({ model: theirs, why: "chosen", tools: "full" })
    expect(pickCallBrain([small, ours], { chosen, local })?.why).toBe("ours")
    expect(pickCallBrain([theirs, small], { local })?.why).toBe("local")
    expect(pickCallBrain([theirs], { local })?.why).toBe("first")
    expect(pickCallBrain([], { local })).toBeUndefined()
  })

  test("gets few tools when it is small and runs here, and none when it cannot use any", () => {
    expect(pickCallBrain([small], { local })?.tools).toBe("small")
    expect(pickCallBrain([model("ollama", "qwen3-14b")], { local })?.tools).toBe("full")
    expect(pickCallBrain([model("ollama", "gemma-3-4b")], { local })?.tools).toBe("full")
    expect(pickCallBrain([model("ollama", "tiny", false)], { local })?.tools).toBe("none")
  })
})
