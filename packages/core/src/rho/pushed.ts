export * as PushedBranches from "./pushed.js"

/**
 * The branches a chat's agent pushed. git itself writes every push down, in the log of its picture of the other side
 * (`.git/logs/refs/remotes/…`, "update by push"): that is read, never what the model says it did.
 */
import type { Pushed } from "@openrho/schema/pushed"
import { execFile } from "node:child_process"
import fs from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { GuardWords } from "../guard/words.js"
import { which } from "../util/which.js"
import { GitHubAccount } from "./github.js"
import { PullRequests } from "./pull-requests.js"

export type Note = Omit<Pushed.Info, "sessionID" | "agent">

const WAIT_MS = 15_000

const git = (folder: string, ...args: string[]) =>
  new Promise<string | undefined>((resolve) =>
    execFile(
      "git",
      ["-C", folder, ...args],
      { timeout: WAIT_MS, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      (error, stdout) => resolve(error ? undefined : stdout.trim()),
    ),
  )

/** The folders a command line worked in: where it began, where it went to, and the copies it made. */
export function places(command: string, folder: string) {
  const found = new Set([folder])
  let here = folder
  const at = (name: string) => path.resolve(here, name.replace(/^~(?=$|[\\/])/, homedir()))
  for (const words of GuardWords.split(command)) {
    const [head = "", ...args] = words
    if (/^(?:cd|pushd|set-location|sl)$/i.test(head)) {
      const next = args.find((arg) => !arg.startsWith("-"))
      if (next && !next.includes("$")) found.add((here = at(next)))
      continue
    }
    args.forEach((arg, index) => arg === "-C" && args[index + 1] && found.add(at(args[index + 1])))
    const clone = args.indexOf("clone")
    if (clone < 0 || !/^(?:git|gh)$/.test(head)) continue
    const [from, to] = args.slice(clone + 1).filter((arg) => !arg.startsWith("-"))
    const name =
      to ??
      from
        ?.replace(/[\\/]+$/, "")
        .split(/[\\/:]/)
        .at(-1)
        ?.replace(/\.git$/, "")
    if (name) found.add(at(name))
  }
  return [...found]
}

/** Where git keeps what all copies of a repo share; found without starting git, since every command passes here. */
async function shared(folder: string): Promise<{ top: string; git: string } | undefined> {
  for (let at = folder; ; at = path.dirname(at)) {
    const file = path.join(at, ".git")
    const stat = await fs.stat(file).catch(() => undefined)
    if (stat?.isDirectory()) return { top: at, git: file }
    if (stat?.isFile()) {
      const own = /^gitdir:\s*(.+)$/m.exec(await fs.readFile(file, "utf8").catch(() => ""))?.[1]?.trim()
      if (!own) return undefined
      const dir = path.resolve(at, own)
      const common = await fs.readFile(path.join(dir, "commondir"), "utf8").catch(() => undefined)
      return { top: at, git: common ? path.resolve(dir, common.trim()) : dir }
    }
    if (path.dirname(at) === at) return undefined
  }
}

/** The address without a name or a key in it. */
export function address(remote: string) {
  const web =
    /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(remote) ??
    /^(?:[^@/\\]+@)?([\w-]+(?:\.[\w-]+)+):(.+?)(?:\.git)?\/?$/.exec(remote)
  if (!web)
    return {
      repo:
        remote
          .split(/[\\/]/)
          .filter(Boolean)
          .at(-1)
          ?.replace(/\.git$/, "") ?? remote,
    }
  const repo = web[2]
  return { repo, host: web[1] }
}

/** Every branch pushed from these folders since then. */
export async function since(folders: readonly string[], from: number): Promise<Note[]> {
  const tops = new Map<string, { top: string; git: string }>()
  for (const folder of folders) {
    const found = await shared(folder)
    if (found) tops.set(found.git, found)
  }
  const found = await Promise.all(
    Array.from(tops.values(), async ({ top, git: dir }) => {
      const logs = path.join(dir, "logs", "refs", "remotes")
      const files = await fs.readdir(logs, { recursive: true, withFileTypes: true }).catch(() => [])
      return Promise.all(
        files
          .filter((file) => file.isFile())
          .map(async (file) => {
            const full = path.join(file.parentPath, file.name)
            const stat = await fs.stat(full).catch(() => undefined)
            // git writes whole seconds, a file system may too.
            if (!stat || stat.mtimeMs < from - 1_000) return undefined
            const text = await fs.readFile(full, "utf8").catch(() => "")
            const line = /^([0-9a-f]+) ([0-9a-f]+) .* (\d+) [+-]\d{4}\tupdate by push/.exec(
              text.trimEnd().split("\n").at(-1) ?? "",
            )
            if (!line || Number(line[3]) * 1000 < from - 1_000) return undefined
            const [remote, ...branch] = path.relative(logs, full).split(path.sep)
            return describe({
              folder: top,
              remote,
              branch: branch.join("/"),
              before: line[1],
              now: line[2],
              at: Number(line[3]) * 1000,
            })
          }),
      )
    }),
  )
  return found.flat().filter((item): item is Note => item !== undefined)
}

/** The branch this folder is on, and the place it is pushed to; nothing outside git, off a branch or without a remote. */
export async function here(folder: string): Promise<Note | undefined> {
  const found = await shared(folder)
  const own = found && (await git(found.top, "symbolic-ref", "--short", "HEAD"))
  if (!own) return undefined
  const remotes = (await git(found.top, "remote"))?.split("\n").filter(Boolean) ?? []
  const set = await git(found.top, "config", `branch.${own}.remote`)
  const remote = set && remotes.includes(set) ? set : remotes.includes("origin") ? "origin" : remotes[0]
  if (!remote) return undefined
  // A branch may stand under another name on the other side.
  const far = remote === set ? await git(found.top, "config", `branch.${own}.merge`) : undefined
  const branch = far?.replace(/^refs\/heads\//, "") || own
  return describe({ folder: found.top, remote, branch, now: "HEAD", at: 0 })
}

async function describe(input: {
  folder: string
  remote: string
  branch: string
  /** What the push replaced. Without it nothing was pushed, and the size of the change is not counted. */
  before?: string
  now: string
  at: number
}): Promise<Note> {
  const { folder, remote, branch } = input
  const place = address((await git(folder, "remote", "get-url", "--push", remote)) ?? remote)
  const head = await git(folder, "symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`)
  const base =
    head?.slice(remote.length + 1) ??
    (await (async () => {
      for (const name of ["main", "master"])
        if (await git(folder, "rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${name}`)) return name
      return undefined
    })())
  const from =
    input.before === undefined
      ? undefined
      : base === undefined || base === branch
        ? /^0+$/.test(input.before)
          ? undefined
          : input.before
        : await git(folder, "merge-base", `refs/remotes/${remote}/${base}`, input.now)
  const stat = from ? ((await git(folder, "diff", "--shortstat", from, input.now)) ?? "") : ""
  const count = (word: RegExp) => Number(word.exec(stat)?.[1] ?? 0)
  const github = place.host !== undefined && /(?:^|\.)github\./.test(place.host)
  return {
    repo: place.repo,
    branch,
    base: base ?? null,
    folder,
    at: input.at,
    files: count(/(\d+) files? changed/),
    additions: count(/(\d+) insertion/),
    deletions: count(/(\d+) deletion/),
    page: github
      ? base && base !== branch
        ? `https://${place.host}/${place.repo}/compare/${encodeURI(base)}...${encodeURI(branch)}?expand=1`
        : `https://${place.host}/${place.repo}/commits/${encodeURI(branch)}`
      : null,
    pull: null,
    live: null,
  }
}

const name = (item: Pick<Note, "page" | "repo">) => {
  const host = item.page ? new URL(item.page).host : "github.com"
  return host === "github.com" ? item.repo : `${host}/${item.repo}`
}

/** What GitHub says of it now. `gh` runs in the home folder: nothing in a project may change what it does. */
export async function look<A extends Note>(item: A, options?: GitHubAccount.Options): Promise<A> {
  const gh = options?.gh === undefined ? which("gh") : options.gh
  if (!gh || !item.page) return item
  const found = PullRequests.newest(
    await GitHubAccount.run(gh, PullRequests.FOR_BRANCH(name(item), item.branch), undefined, homedir()),
  )
  if (!found) return { ...item, pull: null, live: null }
  return { ...item, pull: found.pull, live: found.merged ? await live(gh, item, found.merged) : null }
}

async function live(gh: string, item: Note, commit: string): Promise<string | null> {
  if (item.live !== null) return item.live
  const { host } = new URL(item.page!)
  const ask = (address: string, pick: string) =>
    GitHubAccount.run(
      gh,
      ["api", "--hostname", host, `repos/${item.repo}/${address}`, "--jq", pick],
      undefined,
      homedir(),
    ).then(
      (text) => text.trim(),
      () => "",
    )
  const id = await ask(
    `deployments?sha=${commit}&per_page=10`,
    'map(select(.production_environment or (.environment | test("^prod"; "i")))) | .[0].id // empty',
  )
  if (!/^\d+$/.test(id)) return null
  const said = await ask(
    `deployments/${id}/statuses?per_page=1`,
    '.[0] | select(.state == "success") | "ok " + (.environment_url // "")',
  )
  return said.startsWith("ok") ? said.slice(3).trim() : null
}

/** Opens the pull request, in the person's name and with git's own words for it. Gives its address. */
export async function open(item: Note, draft: boolean, options?: GitHubAccount.Options) {
  const gh = options?.gh === undefined ? which("gh") : options.gh
  if (!gh) throw new GitHubAccount.GitHubError("GitHub's program gh is not on this computer")
  if (!item.page || !item.base || item.base === item.branch)
    throw new GitHubAccount.GitHubError("There is no other branch to put this one into")
  const text = await GitHubAccount.run(
    gh,
    [
      ...["pr", "create", "-R", name(item), "--head", item.branch, "--base", item.base, "--fill"],
      ...(draft ? ["--draft"] : []),
    ],
    undefined,
    item.folder,
  )
  return /https:\/\/\S+\/pull\/\d+/.exec(text)?.[0]
}
