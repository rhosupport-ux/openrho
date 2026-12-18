import { expect, test } from "bun:test"
import { actionDuration, actionWords } from "../src/routes/session/action-words"

const words = (name: string, input: Record<string, unknown>, state: Parameters<typeof actionWords>[0]["state"], metadata = {}) =>
  actionWords({ name, input, metadata, state })

test("an edit names the file and its line counts, in the tense of its state", () => {
  const metadata = { files: [{ relativePath: "src/net/retry.ts", additions: 1, deletions: 1 }] }
  expect(words("edit", { filePath: "src/net/retry.ts" }, "done", metadata)).toEqual({
    title: "Edited retry.ts",
    summary: "src/net/retry.ts · +1 −1",
  })
  expect(words("edit", { filePath: "src/net/retry.ts" }, "running").title).toBe("Editing retry.ts")
})

test("a search says what it looked for and how many matches", () => {
  expect(words("grep", { pattern: "retryDelay" }, "done", { matches: 3 })).toEqual({
    title: "Searched for retryDelay",
    summary: "3 matches",
  })
  expect(words("grep", { pattern: "x" }, "running", { matches: 1 })).toEqual({ title: "Searching for x", summary: "" })
})

test("a read names the file", () => {
  expect(words("read", { filePath: "src/net/retry.ts" }, "done")).toEqual({
    title: "Read retry.ts",
    summary: "src/net/retry.ts",
  })
})

test("a command uses the agent's description as its verb, and adds the exit code once it ends", () => {
  const input = { command: "npm test", description: "Run the tests" }
  expect(words("shell", input, "running")).toEqual({ title: "Running the tests", summary: "npm test" })
  expect(words("shell", input, "done", { exit: 0 })).toEqual({ title: "Ran the tests", summary: "npm test · Exit 0" })
  // A failure leads with the exit, so the reason beside it stays in view.
  expect(words("shell", { command: "npm run deploy", description: "Run the deploy" }, "failed", { exit: 1 })).toEqual({
    title: "Ran the deploy",
    summary: "Exit 1",
  })
  expect(words("shell", { command: "git push", description: "Push the changes to GitHub" }, "needs-you").title).toBe(
    "Asking to push the changes to GitHub",
  )
})

test("a command without a description is named by its program", () => {
  expect(words("bash", { command: "git switch -c retry-delay" }, "done", { exit: 0 })).toEqual({
    title: "Ran git switch",
    summary: "-c retry-delay · Exit 0",
  })
  expect(words("shell", { command: "npm run deploy" }, "failed", { exit: 1 }).summary).toBe("deploy · Exit 1")
})

test("an MCP or unknown tool is called by its name", () => {
  expect(words("imagine_generate", { prompt: "a bear" }, "done").title).toBe("Called imagine_generate")
})

test("times read as the app shows them", () => {
  expect(actionDuration(800)).toBe("0.8 s")
  expect(actionDuration(3100)).toBe("3.1 s")
  expect(actionDuration(12_400)).toBe("12 s")
  expect(actionDuration(65_000)).toBe("1 m 5 s")
  expect(actionDuration(undefined)).toBe("")
})
