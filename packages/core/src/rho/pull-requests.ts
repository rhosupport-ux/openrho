export * as PullRequests from "./pull-requests.js"

/**
 * The pull requests of a folder's GitHub repo, as the person's own signed-in `gh` sees them. OpenRho keeps no GitHub
 * token for this. It only reads: nothing here answers, merges or closes.
 */
import { PullRequest } from "@openrho/schema/pull-request"
import { Schema } from "effect"
import { execFile } from "node:child_process"
import { which } from "../util/which.js"

const WAIT_MS = 20_000
const MAX_BYTES = 16 * 1024 * 1024
const FIELDS =
  "number,title,state,isDraft,url,headRefName,baseRefName,author,updatedAt,statusCheckRollup,reviewDecision,mergeCommit,mergeable"

// A check run has a status and a conclusion, a commit status only a state.
const Check = Schema.Struct({
  status: Schema.optional(Schema.NullOr(Schema.String)),
  conclusion: Schema.optional(Schema.NullOr(Schema.String)),
  state: Schema.optional(Schema.NullOr(Schema.String)),
})

const Row = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  state: Schema.String,
  isDraft: Schema.Boolean,
  url: Schema.String,
  headRefName: Schema.String,
  baseRefName: Schema.String,
  author: Schema.optional(Schema.NullOr(Schema.Struct({ login: Schema.optional(Schema.String) }))),
  updatedAt: Schema.String,
  statusCheckRollup: Schema.optional(Schema.NullOr(Schema.Array(Check))),
  reviewDecision: Schema.optional(Schema.NullOr(Schema.String)),
  mergeable: Schema.optional(Schema.NullOr(Schema.String)),
  mergeCommit: Schema.optional(Schema.NullOr(Schema.Struct({ oid: Schema.String }))),
})

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Row)))

const GOOD = ["SUCCESS", "NEUTRAL"]
const REVIEWS: Record<string, PullRequest.Info["review"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  REVIEW_REQUIRED: "waiting",
}

function checks(rows: readonly (typeof Check.Type)[]): PullRequest.Info["checks"] {
  const words = rows.map((row) => {
    if (row.state) return row.state
    return row.status === "COMPLETED" ? (row.conclusion ?? "") : "PENDING"
  })
  const counted = words.filter((word) => word !== "SKIPPED")
  if (!counted.length) return null
  const passed = counted.filter((word) => GOOD.includes(word)).length
  const running = counted.filter((word) => word === "PENDING" || word === "EXPECTED").length
  return { passed, running, failed: counted.length - passed - running }
}

const info = (row: typeof Row.Type): PullRequest.Info => ({
  number: row.number,
  title: row.title,
  state: row.state === "MERGED" ? "merged" : row.state === "CLOSED" ? "closed" : row.isDraft ? "draft" : "open",
  url: row.url,
  branch: row.headRefName,
  base: row.baseRefName,
  author: row.author?.login ?? "",
  updatedAt: row.updatedAt,
  checks: checks(row.statusCheckRollup ?? []),
  review: REVIEWS[row.reviewDecision ?? ""] ?? null,
  ...(row.mergeable === "CONFLICTING" ? { conflict: true } : {}),
})

/** What `gh pr list --json` printed. */
export const parse = (text: string): PullRequest.Info[] => decode(text).map(info)

/** The newest pull request of a branch, and the commit it was merged as. */
export const newest = (text: string) =>
  decode(text)
    .toSorted((a, b) => b.number - a.number)
    .slice(0, 1)
    .map((row) => ({ pull: info(row), merged: row.mergeCommit?.oid }))
    .at(0)

export const FOR_BRANCH = (repo: string, branch: string) =>
  ["pr", "list", "-R", repo, "--head", branch, "--state", "all", "--limit", "10", "--json", FIELDS] as const

/** Why `gh` gave no list, or undefined when it is none of the reasons a person can do something about. */
export function reason(exitCode: unknown, stderr: string): "signed_out" | "no_remote" | undefined {
  // `gh` keeps exit code 4 for "sign in first"; a token GitHub no longer takes is an ordinary failure.
  if (exitCode === 4 || /gh auth login|HTTP 401|Bad credentials/i.test(stderr)) return "signed_out"
  if (/no git remotes|not a git repository|none of the git remotes/i.test(stderr)) return "no_remote"
  return undefined
}

/** What one run of `gh` printed, what it complained, and how it ended. */
export type Answer = {
  readonly out: string
  readonly err: string
  /** The exit code, null when a signal or the time limit ended it, or the system's error code. */
  readonly code: number | string | null
  readonly killed: boolean
}

/** Runs `gh` once, for a read, in a folder and with its own prompt turned off. Arguments always as a list. */
export function ask(input: { gh: string; args: readonly string[]; directory: string }): Promise<Answer> {
  return new Promise((resolve) =>
    execFile(
      input.gh,
      input.args,
      {
        cwd: input.directory,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
        timeout: WAIT_MS,
        maxBuffer: MAX_BYTES,
        windowsHide: true,
      },
      (error, stdout, stderr) =>
        resolve({
          out: stdout,
          err: stderr,
          code: error ? (error.code ?? null) : 0,
          killed: error?.killed ?? false,
        }),
    ),
  )
}

export async function list(input: {
  directory: string
  state?: "open" | "all"
  limit?: number
  /** GitHub's program; looked up on the PATH, never in the folder itself. */
  gh?: string | null
}): Promise<PullRequest.List> {
  const gh = input.gh === undefined ? which("gh") : input.gh
  if (!gh) return { access: "no_gh", items: [] }
  const args = ["pr", "list", "--state", input.state ?? "open", "--limit", `${input.limit ?? 30}`, "--json", FIELDS]
  const answer = await ask({ gh, args, directory: input.directory })

  if (answer.code !== 0) {
    const access = reason(answer.code, answer.err)
    if (access) return { access, items: [] }
    throw new Error(answer.killed ? "GitHub did not answer in time" : answer.err.trim() || "gh failed")
  }

  try {
    return { access: "ready", items: parse(answer.out) }
  } catch (cause) {
    throw new Error("gh answered something unexpected", { cause })
  }
}
