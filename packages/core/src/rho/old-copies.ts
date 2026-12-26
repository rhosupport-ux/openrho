export * as OldCopies from "./old-copies.js"

import { execFile } from "node:child_process"
import { lstat, readdir, realpath } from "node:fs/promises"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { gitExecutable } from "../util/git-executable.js"

/**
 * May a folder copy (a git worktree) go by itself? Only when every answer is read and every answer is yes: a question
 * that cannot be answered keeps the copy. This only looks; the one caller deletes with `git worktree remove` and no
 * `--force`, right after the look.
 */
export type Why =
  | "main" // the project folder itself
  | "locked"
  | "changes"
  | "hidden" // files git was told not to look at
  | "ignored" // an ignored file that does not come back by itself
  | "no-remote"
  | "unreachable" // the server could not be asked
  | "commits" // work that is only on this computer
  | "stash"
  | "chat"
  | "recent"
  | "linked"
  | "unreadable"

export type Verdict = { go: true } | { go: false; why: Why; count?: number }

export interface Input {
  readonly copy: string
  readonly project: string
  /** The project's other copies: a link from one of them into this one keeps it. */
  readonly others: readonly string[]
  /** How many chats that are not archived work in this copy. */
  readonly chats: number
  readonly now?: number
  readonly quietDays?: number
  /** Whether a remote's address is on another computer. */
  readonly offComputer?: (url: string) => boolean
}

/** Ignored folders that a package manager or a framework always brings back. Anything else ignored may be somebody's own file. */
// `dist`, `build` and `.cache` are not here: people keep their own files in folders of those names.
const REBUILT = new Set(["node_modules", ".next", ".turbo", "__pycache__", ".pytest_cache"])

const DAY = 24 * 60 * 60 * 1000

/**
 * Whether a folder is a copy OpenRho made: it lies in OpenRho's own `worktree` folder. `git worktree list` also reports
 * the worktrees a person made themselves, and those are never counted or cleared.
 */
export async function madeByOpenRho(data: string) {
  const own = resolve(data, "worktree")
  const root = await realpath(own).catch(() => own)
  return (directory: string) => {
    const inner = relative(root, resolve(directory))
    return inner !== "" && inner !== ".." && !inner.startsWith(".." + sep) && !isAbsolute(inner)
  }
}

/** A web or ssh address. A path, or a `file:` address, lives on this computer and goes when the disk goes. */
export function offThisComputer(url: string) {
  if (/^(https?|ssh|git):\/\//i.test(url)) return !/^[a-z+]+:\/\/([^/@]*@)?(localhost|127\.|\[::1\])/i.test(url)
  // scp form, `user@host:path`; one letter before the colon is a Windows drive.
  return /^([^/\\@]+@)?[^/\\:]{2,}:(?!\/\/)/.test(url)
}

function git(cwd: string, args: string[], timeout = 60_000) {
  return new Promise<string>((done, fail) => {
    execFile(
      gitExecutable(),
      args,
      {
        cwd,
        timeout,
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        // No index refresh (it would look like somebody wrote here) and never a question to the person.
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      },
      (error, stdout) => (error ? fail(error) : done(stdout)),
    )
  })
}

const lines = (text: string) => text.split("\n").filter(Boolean)

const inside = (parent: string, child: string) => {
  const path = relative(parent, child)
  return path === "" || (!path.startsWith("..") && !isAbsolute(path))
}

/** The newest write to anything that would be lost. Throws when a folder cannot be read. */
async function newestWrite(folder: string, newest = 0): Promise<number> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.name === ".git" || (entry.isDirectory() && REBUILT.has(entry.name))) continue
    const path = join(folder, entry.name)
    newest = Math.max(newest, (await lstat(path)).mtimeMs)
    if (entry.isDirectory()) newest = await newestWrite(path, newest)
  }
  return newest
}

/** Whether a link in one of these folders, or one level under it, points into the copy. */
async function linkedInto(copy: string, folders: readonly string[]) {
  const look = async (folder: string, depth: number): Promise<boolean> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isSymbolicLink()) {
        const target = await realpath(path).catch(() => undefined)
        if (target && inside(copy, target)) return true
      } else if (depth > 0 && entry.isDirectory() && entry.name !== ".git" && path !== copy) {
        if (await look(path, depth - 1)) return true
      }
    }
    return false
  }
  for (const folder of folders) if (await look(folder, 1)) return true
  return false
}

export async function inspect(input: Input): Promise<Verdict> {
  const keep = (why: Why, count?: number): Verdict => ({ go: false, why, ...(count ? { count } : {}) })
  try {
    const copy = await realpath(input.copy)
    const project = await realpath(input.project)
    if (copy === project) return keep("main")
    const [gitDir, commonDir, top] = lines(
      await git(copy, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir", "--show-toplevel"]),
    )
    if (!gitDir || !commonDir || !top || (await realpath(top)) !== copy) return keep("unreadable")
    if (resolve(gitDir) === resolve(commonDir)) return keep("main")
    if (await lstat(join(gitDir, "locked")).then(() => true, () => false)) return keep("locked")
    if (input.chats > 0) return keep("chat", input.chats)

    // What git was told not to look at: a small letter is "assume unchanged", S is "skip worktree".
    const hidden = lines(await git(copy, ["ls-files", "-v"])).filter((line) => /^[a-zS] /.test(line))
    if (hidden.length) return keep("hidden", hidden.length)

    const status = (await git(copy, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching"]))
      .split("\0")
      .filter(Boolean)
    const changed = status.filter((item) => !item.startsWith("!! "))
    if (changed.length) return keep("changes", changed.length)
    const own = status
      .map((item) => item.slice(3).replace(/\/$/, ""))
      .filter((path) => !path.split("/").some((part) => REBUILT.has(part)))
    if (own.length) return keep("ignored", own.length)
    // A gitlink (mode 160000) hides the folder it names from `git status`; the copy stays.
    const gitlinks = lines(await git(copy, ["ls-files", "-s"])).some((line) => line.startsWith("160000 "))
    if (gitlinks || (await lstat(join(copy, ".gitmodules")).then(() => true, () => false))) return keep("unreadable")

    const away = input.offComputer ?? offThisComputer
    const remotes: string[] = []
    for (const name of lines(await git(copy, ["remote"]))) {
      if (away((await git(copy, ["remote", "get-url", name])).trim())) remotes.push(name)
    }
    if (!remotes.length) return keep("no-remote")
    for (const name of remotes) {
      const asked = await git(copy, ["fetch", "--prune", "--no-tags", name], 120_000).then(
        () => true,
        () => false,
      )
      if (!asked) return keep("unreachable")
    }
    // HEAD and everywhere the copy's HEAD has been: what is reachable from no server, branch or tag goes with the copy.
    // A history that cannot be read is not an empty one: the outer catch keeps the copy.
    const been = [...new Set(lines(await git(copy, ["log", "-g", "--format=%H", "HEAD", "--"])))]
    const safe = remotes.map((name) => `--remotes=${name}/*`)
    const unpushed = lines(await git(copy, ["rev-list", "HEAD", "--not", ...safe]))
    const left = been.length
      ? lines(await git(copy, ["rev-list", ...been, "--not", ...safe, "--branches", "--tags"]))
      : []
    if (unpushed.length || left.length) return keep("commits", new Set([...unpushed, ...left]).size)

    // The stash is shared by all copies; an entry names the branch it was made on.
    const branch = (await git(copy, ["branch", "--show-current"])).trim() || "(no branch)"
    const stashed = lines(await git(copy, ["stash", "list", "--format=%gs"])).filter(
      (line) => line.startsWith(`WIP on ${branch}:`) || line.startsWith(`On ${branch}:`),
    )
    if (stashed.length) return keep("stash", stashed.length)

    if (await linkedInto(copy, [project, ...input.others.filter((other) => resolve(other) !== copy)]))
      return keep("linked")

    const quiet = (input.quietDays ?? 7) * DAY
    const marks = await Promise.all(
      // HEAD and its log move when somebody commits or switches; the index when somebody stages.
      ["HEAD", "index", "logs/HEAD"].map((name) =>
        lstat(join(gitDir, name)).then(
          (info) => info.mtimeMs,
          () => 0,
        ),
      ),
    )
    const newest = Math.max(await newestWrite(copy), ...marks)
    if ((input.now ?? Date.now()) - newest < quiet) return keep("recent")
    return { go: true }
  } catch {
    return keep("unreadable")
  }
}
