import { expect, test } from "bun:test"
import type { JobInfo } from "@openrho/client/promise"
import { jobTitle, jobWaitsForYou } from "./format"

// SAFETY: the helper fixture supplies every job field read by jobWaitsForYou.
const helper = {
  kind: "subagent",
  id: "job_helper",
  sessionID: "ses_parent",
  childSessionID: "ses_child",
  status: "running",
  agent: "explore",
  description: "Check the release notes",
  time: { started: 1 },
} as JobInfo

function requests(sessionID: string, type: "permission" | "form" | "other") {
  return {
    session: {
      permission: {
        list: (id: string) => (id === sessionID && type === "permission" ? [{}] : []),
      },
      form: {
        list: (id: string) =>
          id === sessionID && type !== "permission"
            ? [{ metadata: { kind: type === "form" ? "question" : "other" } }]
            : [],
      },
    },
  }
}

test("a helper waiting for permission or an answer says it waits for you", () => {
  expect(jobWaitsForYou(helper, requests("ses_child", "permission"))).toBe(true)
  expect(jobWaitsForYou(helper, requests("ses_child", "form"))).toBe(true)
})

test("a helper does not borrow its parent's request or an unrelated form", () => {
  expect(jobWaitsForYou(helper, requests("ses_parent", "permission"))).toBe(false)
  expect(jobWaitsForYou(helper, requests("ses_child", "other"))).toBe(false)
})

test("a command reads requests on its owning chat", () => {
  // SAFETY: the shell fixture supplies every job field read by jobWaitsForYou.
  const shell = { ...helper, kind: "shell", shellID: "shell_one", command: "sleep 60" } as JobInfo

  expect(jobWaitsForYou(shell, requests("ses_parent", "permission"))).toBe(true)
})

test("a name of the person's own stands in place of the first name", () => {
  // SAFETY: the shell fixture supplies every job field read by jobTitle.
  const shell = { ...helper, kind: "shell", shellID: "shell_one", command: "bun --watch src" } as JobInfo
  const t = <Key extends string>(key: Key) => key

  expect(jobTitle(shell, t, "Deploy watch")).toBe("Deploy watch")
  expect(jobTitle(shell, t)).toBe("openrho.jobs.command")
  expect(jobTitle(shell, t, "   ")).toBe("openrho.jobs.command")
})
