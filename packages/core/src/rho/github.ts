export * as GitHubAccount from "./github.js"

/**
 * GitHub as the person's own signed-in `gh` sees it: their pull requests, their repos, and copies of repos. OpenRho
 * keeps no GitHub token. It writes one thing, a comment, and only when the person sends it.
 */
import { GitHub } from "@openrho/schema/github"
import type { PullRequest } from "@openrho/schema/pull-request"
import { Schema } from "effect"
import { type ChildProcess, execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import fs from "node:fs/promises"
import path from "node:path"
import { which } from "../util/which.js"
import { PullRequests } from "./pull-requests.js"

const WAIT_MS = 30_000
const MAX_BYTES = 32 * 1024 * 1024
const MAX_DIFF = 200_000
const PAGES = 5

/** Something the person can read and act on. */
export class GitHubError extends Error {}

export class SignedOut extends Error {}

const env = () => ({ ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" })

export interface Options {
  /** GitHub's program; looked up on the PATH. */
  readonly gh?: string | null
}

const program = (options?: Options) => (options?.gh === undefined ? which("gh") : options.gh)

/** Runs `gh`; its answer, or an error a person can read. */
export function run(gh: string, args: readonly string[], input?: string, cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      gh,
      args,
      { cwd, env: env(), timeout: WAIT_MS, maxBuffer: MAX_BYTES, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        if (PullRequests.reason(error.code, stderr) === "signed_out") return reject(new SignedOut())
        reject(
          new GitHubError(
            error.killed ? "GitHub did not answer in time" : stderr.trim().split("\n").at(-1) || "gh failed",
          ),
        )
      },
    )
    child.stdin?.on("error", () => undefined)
    child.stdin?.end(input)
  })
}

const Contexts = Schema.Array(
  Schema.Struct({
    name: Schema.optional(Schema.NullOr(Schema.String)),
    context: Schema.optional(Schema.NullOr(Schema.String)),
    status: Schema.optional(Schema.NullOr(Schema.String)),
    conclusion: Schema.optional(Schema.NullOr(Schema.String)),
    state: Schema.optional(Schema.NullOr(Schema.String)),
    title: Schema.optional(Schema.NullOr(Schema.String)),
    description: Schema.optional(Schema.NullOr(Schema.String)),
    detailsUrl: Schema.optional(Schema.NullOr(Schema.String)),
    targetUrl: Schema.optional(Schema.NullOr(Schema.String)),
  }),
)

const Author = Schema.optional(Schema.NullOr(Schema.Struct({ login: Schema.String })))

const Row = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  state: Schema.String,
  isDraft: Schema.Boolean,
  url: Schema.String,
  headRefName: Schema.String,
  baseRefName: Schema.String,
  updatedAt: Schema.String,
  reviewDecision: Schema.optional(Schema.NullOr(Schema.String)),
  mergeable: Schema.optional(Schema.NullOr(Schema.String)),
  repository: Schema.Struct({ nameWithOwner: Schema.String }),
  author: Author,
  commits: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        commit: Schema.Struct({
          statusCheckRollup: Schema.NullOr(Schema.Struct({ contexts: Schema.Struct({ nodes: Contexts }) })),
        }),
      }),
    ),
  }),
})

const FIELDS = `number title state isDraft url headRefName baseRefName updatedAt reviewDecision mergeable
  repository { nameWithOwner } author { login }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    ... on CheckRun { name status conclusion title detailsUrl }
    ... on StatusContext { context state description targetUrl }
  } } } } } }`

const Search = Schema.Struct({ nodes: Schema.Array(Row) })
const decodeLists = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ data: Schema.Struct({ open: Search, asked: Search, merged: Search }) })),
)

const checksOf = (row: typeof Row.Type): GitHub.Check[] =>
  (row.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map((check) => {
    const word = check.state ?? (check.status === "COMPLETED" ? (check.conclusion ?? "") : "PENDING")
    const detail = check.title ?? check.description
    const url = check.detailsUrl ?? check.targetUrl

    return {
      name: check.name ?? check.context ?? "",
      state:
        word === "SKIPPED"
          ? "skipped"
          : word === "PENDING" || word === "EXPECTED"
            ? "running"
            : word === "SUCCESS" || word === "NEUTRAL"
              ? "passed"
              : "failed",
      ...(detail ? { detail } : {}),
      ...(url ? { url } : {}),
    }
  })

function pull(row: typeof Row.Type, asked: boolean, mine: boolean): GitHub.Pull {
  const tests = checksOf(row).filter((check) => check.state !== "skipped")
  const count = (state: GitHub.Check["state"]) => tests.filter((check) => check.state === state).length
  const checks = tests.length ? { passed: count("passed"), failed: count("failed"), running: count("running") } : null
  const reviews: Record<string, PullRequest.Info["review"]> = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changes_requested",
    REVIEW_REQUIRED: "waiting",
  }
  const review = reviews[row.reviewDecision ?? ""] ?? null
  const state =
    row.state === "MERGED" ? "merged" : row.state === "CLOSED" ? "closed" : row.isDraft ? ("draft" as const) : "open"

  return {
    number: row.number,
    title: row.title,
    state,
    url: row.url,
    branch: row.headRefName,
    base: row.baseRefName,
    author: row.author?.login ?? "",
    updatedAt: row.updatedAt,
    checks,
    review,
    ...(row.mergeable === "CONFLICTING" ? { conflict: true } : {}),
    repo: row.repository.nameWithOwner,
    needsYou: asked || (mine && state === "open" && (!!checks?.failed || review === "changes_requested")),
  }
}

/** The person's open and lately merged pull requests, and the ones waiting for their review. */
export async function pulls(options?: Options): Promise<GitHub.Pulls> {
  const gh = program(options)
  if (!gh) return { access: "no_gh", items: [] }
  const search = (words: string, first: number) =>
    `search(query: "is:pr archived:false sort:updated-desc ${words}", type: ISSUE, first: ${first}) { nodes { ... on PullRequest { ${FIELDS} } } }`
  const query = `query { open: ${search("is:open author:@me", 50)} asked: ${search("is:open review-requested:@me", 30)} merged: ${search("is:merged author:@me", 30)} }`

  return run(gh, ["api", "graphql", "-f", `query=${query}`]).then(
    (text) => {
      const { open, asked, merged } = read(() => decodeLists(text)).data
      const wanted = new Set(asked.nodes.map((row) => row.url))
      const mine = new Set(open.nodes.map((row) => row.url))
      const items = [
        ...open.nodes.map((row) => pull(row, wanted.has(row.url), true)),
        ...asked.nodes.filter((row) => !mine.has(row.url)).map((row) => pull(row, true, false)),
        ...merged.nodes.map((row) => pull(row, false, true)),
      ]

      return { access: "ready" as const, items }
    },
    signedOut({ access: "signed_out" as const, items: [] }),
  )
}

const signedOut =
  <A>(value: A) =>
  (error: unknown) => {
    if (error instanceof SignedOut) return value
    throw error
  }

function read<A>(work: () => A): A {
  try {
    return work()
  } catch (cause) {
    throw new GitHubError("GitHub answered something unexpected", { cause })
  }
}

const Words = Schema.Struct({ author: Author, body: Schema.String, createdAt: Schema.String })
const decodeDetail = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      data: Schema.Struct({
        viewer: Schema.Struct({ login: Schema.String }),
        repository: Schema.Struct({
          pullRequest: Schema.Struct({
            ...Row.fields,
            body: Schema.String,
            additions: Schema.Number,
            deletions: Schema.Number,
            reviewRequests: Schema.Struct({
              nodes: Schema.Array(
                Schema.Struct({
                  requestedReviewer: Schema.optional(
                    Schema.NullOr(Schema.Struct({ login: Schema.optional(Schema.String) })),
                  ),
                }),
              ),
            }),
            comments: Schema.Struct({ nodes: Schema.Array(Words) }),
            reviews: Schema.Struct({ nodes: Schema.Array(Words) }),
            reviewThreads: Schema.Struct({
              nodes: Schema.Array(
                Schema.Struct({
                  isResolved: Schema.Boolean,
                  path: Schema.String,
                  comments: Schema.Struct({ nodes: Schema.Array(Words) }),
                }),
              ),
            }),
          }),
        }),
      }),
    }),
  ),
)

const DETAIL = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    ${FIELDS} body additions deletions
    reviewRequests(first: 50) { nodes { requestedReviewer { ... on User { login } } } }
    comments(last: 50) { nodes { author { login } body createdAt } }
    reviews(last: 50) { nodes { author { login } body createdAt } }
    reviewThreads(last: 50) { nodes { isResolved path comments(first: 20) { nodes { author { login } body createdAt } } } }
  } }
}`

const said = (words: typeof Words.Type, file?: string): GitHub.Said[] =>
  words.body.trim()
    ? [{ author: words.author?.login ?? "", at: words.createdAt, text: words.body.trim(), ...(file ? { file } : {}) }]
    : []

export async function detail(url: string, options?: Options): Promise<GitHub.PullDetail> {
  const gh = need(options)
  const parts = new URL(url).pathname.split("/")
  const host = new URL(url).hostname
  const ask = ["api", "graphql", "--hostname", host, "-f", `query=${DETAIL}`, "-f", `owner=${parts[1]}`]
  const [text, diff] = await Promise.all([
    run(gh, [...ask, "-f", `name=${parts[2]}`, "-F", `number=${parts[4]}`]),
    // GitHub gives no diff for a very large change; the rest of the page still counts.
    run(gh, ["pr", "diff", url]).catch((error) => {
      if (error instanceof GitHubError) return ""
      throw error
    }),
  ])
  const { viewer, repository } = read(() => decodeDetail(text)).data
  const row = repository.pullRequest
  const asked = row.reviewRequests.nodes.some((request) => request.requestedReviewer?.login === viewer.login)

  return {
    pull: pull(row, asked, row.author?.login === viewer.login),
    text: row.body,
    tests: checksOf(row),
    added: row.additions,
    removed: row.deletions,
    diff: diff.slice(0, MAX_DIFF),
    cut: diff.length > MAX_DIFF || (!diff && row.additions + row.deletions > 0),
    talk: [
      ...row.comments.nodes.flatMap((words) => said(words)),
      ...row.reviews.nodes.flatMap((words) => said(words)),
      ...row.reviewThreads.nodes
        .filter((thread) => !thread.isResolved)
        .flatMap((thread) => thread.comments.nodes.flatMap((words) => said(words, thread.path))),
    ].toSorted((left, right) => left.at.localeCompare(right.at)),
  }
}

function need(options?: Options): string {
  const gh = program(options)
  if (!gh) throw new GitHubError("GitHub's program, gh, is not on this computer")
  return gh
}

export const comment = (input: GitHub.Comment, options?: Options): Promise<void> =>
  run(need(options), ["pr", "comment", input.url, "--body-file", "-"], input.text).then(() => undefined)

const decodeRepos = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      data: Schema.Struct({
        viewer: Schema.Struct({
          login: Schema.String,
          repositories: Schema.Struct({
            pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean, endCursor: Schema.NullOr(Schema.String) }),
            nodes: Schema.Array(
              Schema.Struct({
                nameWithOwner: Schema.String,
                url: Schema.String,
                isPrivate: Schema.Boolean,
                pushedAt: Schema.NullOr(Schema.String),
              }),
            ),
          }),
        }),
      }),
    }),
  ),
)

const REPOS = `query($after: String) { viewer { login repositories(first: 100, after: $after,
  orderBy: { field: PUSHED_AT, direction: DESC }, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER],
  ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {
  pageInfo { hasNextPage endCursor } nodes { nameWithOwner url isPrivate pushedAt } } } }`

/** The repos the person can reach, the one changed last first. `folders` are the ones already open in OpenRho. */
export async function repos(folders: readonly string[], options?: Options): Promise<GitHub.Repos> {
  const gh = program(options)
  if (!gh) return { access: "no_gh", items: [] }
  const here = await local(folders)
  const items: GitHub.Repo[] = []
  let after: string | undefined
  let login = ""

  try {
    for (let page = 0; page < PAGES; page++) {
      const text = await run(gh, ["api", "graphql", "-f", `query=${REPOS}`, ...(after ? ["-f", `after=${after}`] : [])])
      const { viewer } = read(() => decodeRepos(text)).data
      login = viewer.login
      items.push(
        ...viewer.repositories.nodes.map((repo) => {
          const directory = here.get(repo.nameWithOwner.toLowerCase())

          return {
            name: repo.nameWithOwner,
            url: repo.url,
            private: repo.isPrivate,
            ...(repo.pushedAt ? { changedAt: repo.pushedAt } : {}),
            ...(directory ? { directory } : {}),
          }
        }),
      )
      if (!viewer.repositories.pageInfo.hasNextPage || !viewer.repositories.pageInfo.endCursor) break
      after = viewer.repositories.pageInfo.endCursor
    }
  } catch (error) {
    return signedOut({ access: "signed_out" as const, items: [] })(error)
  }

  return { access: "ready", login, items }
}

/** Which GitHub repo each folder is a copy of, from its git settings. */
async function local(folders: readonly string[]) {
  const pairs = await Promise.all(
    folders.map(async (folder) => {
      const config = await fs.readFile(path.join(folder, ".git", "config"), "utf8").catch(() => "")

      return Array.from(
        config.matchAll(/^\s*url\s*=\s*\S*github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/gm),
        (match) => [match[1].toLowerCase(), folder] as const,
      )
    }),
  )

  return new Map(pairs.flat().toReversed())
}

let signing: { child: ChildProcess; state: GitHub.SignIn } | undefined

export const signInState = (): GitHub.SignIn => signing?.state ?? { state: "idle" }

/** Starts `gh`'s own sign-in. It answers with the code the person types on GitHub's page; `gh` keeps the key. */
export function signIn(options?: Options): Promise<GitHub.SignIn> {
  if (signing?.state.state === "waiting") return Promise.resolve(signing.state)
  const gh = need(options)
  const child = spawn(gh, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"], {
    // Our window opens the page itself, beside the code.
    env: { ...env(), GH_BROWSER: process.platform === "win32" ? "cmd /c rem" : "true" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  })
  const now: { child: ChildProcess; state: GitHub.SignIn } = { child, state: { state: "waiting" } }
  signing = now

  return new Promise((resolve) => {
    let text = ""
    const hear = (chunk: Buffer) => {
      text += chunk.toString()
      const code = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(text)?.[1]
      if (!code || now.state.state !== "waiting" || now.state.code) return
      now.state = { state: "waiting", code, url: "https://github.com/login/device" }
      resolve(now.state)
    }
    child.stdout?.on("data", hear)
    child.stderr?.on("data", hear)
    const end = (state: GitHub.SignIn) => {
      if (now.state.state === "waiting") now.state = state
      resolve(now.state)
    }
    child.on("error", (error) => end({ state: "failed", message: error.message }))
    child.on("close", (code) =>
      end(code === 0 ? { state: "done" } : { state: "failed", message: text.trim().split("\n").at(-1) ?? "" }),
    )
  })
}

export function stopSignIn() {
  signing?.child.kill()
  signing = undefined
}

const clones = new Map<string, { info: GitHub.Clone; child?: ChildProcess }>()

export const cloneList = (): GitHub.Clone[] => Array.from(clones.values(), (item) => item.info)

/** A private repo opens with the person's `gh` sign-in, for this one command and nowhere kept. */
export function gitKey(url: string, options?: Options) {
  const gh = program(options)
  if (!gh || !/^https:\/\/github\.com\//i.test(url)) return []
  return [
    "-c",
    "credential.https://github.com.helper=",
    "-c",
    `credential.https://github.com.helper=!"${gh.replaceAll("\\", "/")}" auth git-credential`,
  ]
}

/** Copies a repo into a folder of its own, in the background; `cloneList` tells how far it is. */
export async function clone(input: GitHub.CloneInput, home: string, options?: Options): Promise<GitHub.Clone> {
  const git = which("git")
  if (!git) throw new GitHubError("Git is not on this computer")
  const directory = path.resolve(
    home,
    input.directory.replace(/^~(?=$|[\\/])/, () => home),
  )
  const inside = await fs.readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw new GitHubError(`Cannot use ${directory}`)
  })
  if (inside.length) throw new GitHubError(`There are already files in ${directory}`)
  if (Array.from(clones.values()).some((item) => item.info.directory === directory && item.info.state === "running"))
    throw new GitHubError(`A copy is already on its way to ${directory}`)
  await fs.mkdir(path.dirname(directory), { recursive: true })
  const key = gitKey(input.url, options)
  const id = randomUUID()
  const child = spawn(git, [...key, "clone", "--progress", "--", input.url, directory], {
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes", LC_ALL: "C" },
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  })
  const item: { info: GitHub.Clone; child?: ChildProcess } = {
    info: { id, url: input.url, directory, state: "running", percent: 0 },
    child,
  }
  clones.set(id, item)
  let text = ""
  child.stderr.on("data", (chunk: Buffer) => {
    text = (text + chunk.toString()).slice(-4_000)
    const step = Array.from(text.matchAll(/(Receiving objects|Resolving deltas|Updating files):\s+(\d+)%/g)).at(-1)
    if (!step) return
    // Fetching is most of the wait; the two steps after it are the last tenth.
    const part = Number(step[2])
    const percent = step[1] === "Receiving objects" ? Math.floor(part * 0.9) : 90 + Math.floor(part / 20)
    item.info = { ...item.info, percent: Math.max(item.info.percent, Math.min(99, percent)) }
  })
  const fail = (message: string) => (item.info = { ...item.info, state: "failed", message })
  child.on("error", (error) => fail(error.message))
  child.on("close", (code) => {
    item.child = undefined
    if (code === 0) item.info = { ...item.info, state: "done", percent: 100 }
    else if (item.info.state === "running") fail(why(text))
  })

  return item.info
}

/** Git's first complaint, which names the cause, without the key words it starts with. */
export const why = (text: string) =>
  text
    .split(/[\r\n]+/)
    .find((line) => /^(?:fatal|error|remote):/.test(line))
    ?.replace(/^(?:fatal|error|remote):\s*/, "") ?? "Git stopped"

/** Stops a copy that runs, with its half-made folder, and forgets it. */
export async function stopClone(id: string) {
  const item = clones.get(id)
  clones.delete(id)
  if (!item?.child) return
  const closed = once(item.child, "close")
  item.child.kill()
  await closed
  // Git clears up after itself, but not when Windows ends it. The folder was empty or not there when it began.
  if (item.info.state !== "done") await fs.rm(item.info.directory, { recursive: true, force: true, maxRetries: 3 })
}
