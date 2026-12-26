export * as GuardLook from "./look.js"

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import type { Look } from "./finding.js"

const MAX_TEXT = 256 * 1024
const MAX_COUNT = 1000
const MAX_FOLDERS = 5000
/** What builds and test runs leave behind. */
const MADE =
  /\.(?:[cm]?js|css|html?|map|wasm|info|xml|whl|o|obj|a|so|dylib|dll|exe|pdb|class|jar|rlib|rmeta|d|tsbuildinfo|pyc|asar|nupkg)$|^(?:pyvenv\.cfg|CACHEDIR\.TAG|\.last-run\.json|coverage[\w.-]*\.json)$/i

/** Reads this computer's disk for the judge. Nothing it meets there ends a check: what cannot be read is not known. */
export function local(home: string | undefined): Look & { readonly real: (path: string) => string } {
  const read = (file: string) =>
    attempt(() => {
      const info = statSync(file)
      return info.isFile() && info.size <= MAX_TEXT ? readFileSync(file, "utf8") : undefined
    })
  const settings = (folder: string) => {
    const git = repository(folder, read)
    return [
      git && read(path.join(git, "config")),
      home && read(path.join(home, ".gitconfig")),
      home && read(path.join(home, ".config", "git", "config")),
    ].filter((text): text is string => typeof text === "string")
  }
  return {
    read,
    exists: (file) => attempt(() => existsSync(file)),
    real: (file) => {
      // The part that is there may be a link; what is not there yet hangs below it.
      let base = file
      const rest: string[] = []
      while (!existsSync(base) && path.dirname(base) !== base) {
        rest.unshift(path.basename(base))
        base = path.dirname(base)
      }
      return path.join(attempt(() => realpathSync(base)) ?? base, ...rest)
    },
    count: (folder) =>
      attempt(() => {
        if (!statSync(folder).isDirectory()) return 1
        const folders = [folder]
        let files = 0
        while (folders.length && files < MAX_COUNT) {
          for (const item of readdirSync(folders.pop()!, { withFileTypes: true })) {
            if (item.isDirectory()) folders.push(path.join(item.parentPath, item.name))
            else files++
          }
        }
        return files
      }),
    list: (folder) =>
      attempt(() =>
        readdirSync(folder, { withFileTypes: true }).map((item) => (item.isDirectory() ? `${item.name}/` : item.name)),
      ),
    branch: (folder) => {
      const git = repository(folder, read, true)
      return git ? /^ref: refs\/heads\/(.+)$/m.exec(read(path.join(git, "HEAD")) ?? "")?.[1] : undefined
    },
    alias: (name, folder) => {
      for (const text of settings(folder)) {
        const part = /\[alias\]([^[]*)/i.exec(text)?.[1]
        const line = part?.split("\n").find((item) => item.split("=")[0].trim().toLowerCase() === name.toLowerCase())
        if (line)
          return line
            .slice(line.indexOf("=") + 1)
            .trim()
            .replace(/^"|"$/g, "")
      }
      return undefined
    },
    own: (folder) => {
      const git = repository(folder, read)
      const text = git ? (read(path.join(git, "config")) ?? "") : ""
      return /\[remote "origin"\]/.test(text) && !/\[remote "upstream"\]/.test(text)
    },
    spare: (file) => {
      const folder = path.dirname(file)
      // No program the project's own settings name is started for a look.
      const git = (...words: string[]) => {
        const done = spawnSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=", "-C", folder, ...words], {
          encoding: "utf8",
          timeout: 2000,
          windowsHide: true,
          env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
        })
        return done.status === 0 ? done.stdout : undefined
      }
      if (/(?:^|[\\/])\.git(?:[\\/]|$)/.test(file)) return undefined
      // A project inside the project, linked, ignored or only lying there: its history stands nowhere else.
      if (path.basename(file) !== "node_modules" && project(file)) return "changed"
      const known = git("ls-files", "-v", "--", file)
      if (known === undefined) return undefined
      if (/^160000 /m.test(git("ls-files", "-s", "--", file) ?? "160000 ")) return "changed"
      if (!known) return git("check-ignore", "-q", "--", file) === undefined ? undefined : "ignored"
      // Files git was told not to look at hold a person's own settings, and it calls them unchanged.
      if (/^[a-zS] /m.test(known)) return "changed"
      // Only what git holds whole and unchanged comes back: one ignored or new file, and it does not.
      return git(
        "status",
        "--porcelain",
        "--ignored",
        "--untracked-files=all",
        "--ignore-submodules=none",
        "--",
        file,
      ) === ""
        ? "kept"
        : "changed"
    },
    built: (folder) =>
      attempt(() => {
        if (!statSync(folder).isDirectory()) return undefined
        const folders = [folder]
        let files = 0
        while (folders.length && files < MAX_COUNT) {
          for (const item of readdirSync(folders.shift()!, { withFileTypes: true })) {
            if (item.isDirectory()) folders.push(path.join(item.parentPath, item.name))
            else if (MADE.test(item.name)) return true
            else files++
          }
        }
        return files === 0
      }),
  }
}

/** Another computer's or a sandbox's disk: nothing is read. */
export const blind: Look = {
  read: () => undefined,
  exists: () => undefined,
  count: () => undefined,
  branch: () => undefined,
  alias: () => undefined,
  own: () => false,
}

/** The git folder of a project; for a second working copy its own part, or the shared one. */
function repository(folder: string, read: (file: string) => string | undefined, own = false) {
  let current = folder
  while (true) {
    const git = path.join(current, ".git")
    if (attempt(() => statSync(git).isDirectory())) return git
    const link = /^gitdir: (.+)$/m.exec(read(git) ?? "")?.[1]
    if (link) {
      const target = path.resolve(current, link.trim())
      if (own) return target
      return path.resolve(target, (read(path.join(target, "commondir")) ?? ".").trim())
    }
    if (path.dirname(current) === current) return undefined
    current = path.dirname(current)
  }
}

/** Whether a git project of its own lies somewhere in the folder, under its usual name or renamed. */
function project(folder: string) {
  const folders = [folder]
  let looked = 0
  while (folders.length > 0 && looked++ < MAX_FOLDERS) {
    const items = attempt(() => readdirSync(folders[0], { withFileTypes: true })) ?? []
    const names = new Set(items.map((item) => item.name))
    if (names.has(".git") || (names.has("HEAD") && names.has("objects") && names.has("refs"))) return true
    for (const item of items)
      if (item.isDirectory() && item.name !== "node_modules") folders.push(path.join(folders[0], item.name))
    folders.shift()
  }
  return false
}

function attempt<A>(read: () => A): A | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}
