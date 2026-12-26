export * as PullChecks from "./pull-checks.js"

/**
 * The checks of one pull request, by name, and the last lines of one failed check's log, as the person's own signed-in
 * `gh` sees them. Reads only: nothing here starts, stops or answers a check.
 */
import { PullRequest } from "@openrho/schema/pull-request"
import { Schema } from "effect"
import { homedir } from "node:os"
import { which } from "../util/which.js"
import { GitHubAccount } from "./github.js"
import { ask, reason } from "./pull-requests.js"

const FIELDS = "name,state,bucket,link,workflow"
/** About how much of a log a person reads before they know what broke. */
const LINES = 40

const Row = Schema.Struct({
  name: Schema.String,
  state: Schema.String,
  bucket: Schema.optional(Schema.NullOr(Schema.String)),
  link: Schema.optional(Schema.NullOr(Schema.String)),
  workflow: Schema.optional(Schema.NullOr(Schema.String)),
})

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Row)))

/** `gh`'s bucket, which says what a check means rather than what it is called. */
const BUCKETS: Record<string, PullRequest.Check["state"]> = {
  pass: "passed",
  fail: "failed",
  cancel: "failed",
  pending: "running",
  skipping: "skipped",
}

/** A check run's conclusion or a commit status's state, when the bucket says nothing. */
const WORDS: Record<string, PullRequest.Check["state"]> = {
  SUCCESS: "passed",
  NEUTRAL: "passed",
  PENDING: "running",
  QUEUED: "running",
  IN_PROGRESS: "running",
  WAITING: "running",
  REQUESTED: "running",
  EXPECTED: "running",
  SKIPPED: "skipped",
}

/** The GitHub Actions job a check's link names, when it is one. A check of another site has none, and no log here. */
export function jobID(link: string | undefined | null) {
  return /\/job\/(\d+)(?:[/?#]|$)/.exec(link ?? "")?.[1]
}

/** The repo and number a pull request's address names. Arguments to `gh` are a list, so neither is ever a command. */
export function parts(url: string) {
  const found = /^https:\/\/([\w.-]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/.exec(url)

  if (!found) throw new GitHubAccount.GitHubError("That is not the address of a pull request")

  return {
    host: found[1] ?? "",
    repo: `${found[2] ?? ""}/${found[3] ?? ""}`,
    number: Number(found[4] ?? 0),
  }
}

/** `gh` names another host's repo as HOST/OWNER/NAME; github.com is the one it assumes. */
const where = (pull: ReturnType<typeof parts>) => (pull.host === "github.com" ? pull.repo : `${pull.host}/${pull.repo}`)

const check = (row: typeof Row.Type): PullRequest.Check => {
  const state = (row.bucket ? BUCKETS[row.bucket] : undefined) ?? WORDS[row.state] ?? "failed"
  const job = jobID(row.link)

  return {
    name: row.name,
    state,
    word: row.state,
    ...(row.workflow ? { workflow: row.workflow } : {}),
    ...(row.link ? { link: row.link } : {}),
    ...(job ? { job } : {}),
  }
}

/** What `gh pr checks --json` printed. */
export const parse = (text: string): PullRequest.Check[] => decode(text).map(check)

/**
 * Every check of one pull request, by name. A failed check is still an answer: `gh` exits 1 when one failed and 8
 * while one runs, so its list is read before its exit code is.
 */
export async function list(input: {
  url: string
  /** Where `gh` runs; the person's home folder, since the address names the repo. */
  directory?: string
  /** GitHub's program; looked up on the PATH, never in the folder itself. */
  gh?: string | null
}): Promise<PullRequest.Checks> {
  const gh = input.gh === undefined ? which("gh") : input.gh
  if (!gh) return { access: "no_gh", items: [] }
  const pull = parts(input.url)
  const answer = await ask({
    gh,
    args: ["pr", "checks", `${pull.number}`, "-R", where(pull), "--json", FIELDS],
    directory: input.directory ?? homedir(),
  })
  const text = answer.out.trim()

  if (text.startsWith("[")) {
    try {
      return { access: "ready", items: parse(text) }
    } catch (cause) {
      throw new GitHubAccount.GitHubError("GitHub answered something unexpected", { cause })
    }
  }

  // No checks at all is said in words, not as an empty list.
  if (/no checks reported/i.test(answer.err) || /no checks reported/i.test(text)) return { access: "ready", items: [] }

  if (answer.code !== 0) {
    const access = reason(answer.code, answer.err)
    if (access) return { access, items: [] }
    throw new GitHubAccount.GitHubError(
      answer.killed ? "GitHub did not answer in time" : answer.err.trim() || "gh failed",
    )
  }

  throw new GitHubAccount.GitHubError("GitHub answered something unexpected")
}

/** The last lines of a failed check's log, when GitHub keeps one for it. */
export async function log(input: {
  url: string
  /** The check's link, from the read of its pull request's checks. */
  link?: string
  directory?: string
  gh?: string | null
}): Promise<PullRequest.CheckLog> {
  const job = jobID(input.link)
  // A check of another site, or a workflow that never made a job, has no log to read.
  if (!job) return { access: "no_log" }
  const gh = input.gh === undefined ? which("gh") : input.gh
  if (!gh) return { access: "no_gh" }
  const pull = parts(input.url)
  const answer = await ask({
    gh,
    args: ["run", "view", "--job", job, "-R", where(pull), "--log-failed"],
    directory: input.directory ?? homedir(),
  })

  if (answer.code !== 0) {
    const access = reason(answer.code, answer.err)
    if (access) return { access }
    throw new GitHubAccount.GitHubError(
      answer.killed ? "GitHub did not answer in time" : answer.err.trim() || "gh failed",
    )
  }

  return { access: "ready", text: last(answer.out) }
}

/**
 * The lines up to the failure. Actions goes on after it with cleaning up, so the end of the log is not where it is
 * explained; and `gh` puts the job, the step and the time before every line, which says nothing here.
 */
const last = (text: string) => {
  const lines = text
    .replace(/\s+$/, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[^\t]*\t[^\t]*\t\uFEFF?(?:\d{4}-\d\d-\d\dT[\d:.]+Z )?/, ""))
  const failure = lines.findLastIndex((line) => line.startsWith("##[error]"))
  const end = failure === -1 ? lines.length : failure + 1
  return lines
    .slice(Math.max(0, end - LINES), end)
    .map((line) => line.replace(/^##\[error\]/, "Error: "))
    .join("\n")
}
