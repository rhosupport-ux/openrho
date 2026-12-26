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

test("a step the person refused says that it did not happen", () => {
  const title = (name: string, input: Record<string, unknown>) => words(name, input, "denied").title
  expect(title("shell", { command: "npm test", description: "Run the tests" })).toBe("Did not run the tests")
  expect(title("shell", { command: "npm run deploy", description: "Ship it" })).toBe("Did not run: Ship it")
  expect(title("shell", { command: "git push origin" })).toBe("Did not run git push")
  expect(title("edit", { filePath: "src/net/retry.ts" })).toBe("Did not edit retry.ts")
  expect(title("write", { filePath: "a.ts" })).toBe("Did not write a.ts")
  expect(title("glob", { pattern: "*.ts" })).toBe("Did not look for *.ts")
  expect(title("imagine_generate", {})).toBe("Did not call imagine_generate")
})

test("times read as the app shows them", () => {
  expect(actionDuration(800)).toBe("0.8 s")
  expect(actionDuration(3100)).toBe("3.1 s")
  expect(actionDuration(12_400)).toBe("12 s")
  expect(actionDuration(65_000)).toBe("1 m 5 s")
  expect(actionDuration(undefined)).toBe("")
})

test("another computer is named first only when the command is nothing but that", () => {
  const shell = (command: string, state: Parameters<typeof actionWords>[0]["state"], description?: string) =>
    words("shell", { command, description }, state, state === "done" || state === "failed" ? { exit: 0 } : {})
  expect(shell("ssh web uptime", "done")).toEqual({ title: "On web: uptime", summary: "ssh web uptime · Exit 0" })
  expect(shell("ssh web 'rm -rf /srv'", "needs-you", "Check the disk")).toEqual({
    title: "Asking to run on web: Check the disk",
    summary: "ssh web 'rm -rf /srv'",
  })
  // More than ssh: the row carries every word of it, and no computer stands for the whole.
  expect(shell("rm -rf ~/shop && ssh web uptime", "needs-you")).toEqual({
    title: "Asking to run rm -rf",
    summary: "~/shop && ssh web uptime",
  })
  expect(shell("ssh one uptime; ssh two reboot", "needs-you")).toEqual({
    title: "Asking to run ssh one",
    summary: "uptime; ssh two reboot",
  })
})

test("a refused command on another computer did not run there, and one with no words says where", () => {
  const title = (command: string, state: Parameters<typeof actionWords>[0]["state"]) =>
    words("shell", { command }, state).title
  expect(title("ssh web 'rm -rf /srv'", "denied")).toBe("Did not run on web: rm -rf /srv")
  expect(title("ssh web", "done")).toBe("Worked on web")
  expect(title("ssh web", "running")).toBe("On web")
  expect(title("ssh web", "needs-you")).toBe("Asking to run on web")
  expect(title("ssh web", "denied")).toBe("Did not run on web")
})
