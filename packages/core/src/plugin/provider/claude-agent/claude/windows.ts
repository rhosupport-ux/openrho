export * as ClaudeWindows from "./windows.js"

import type { Options, SpawnOptions } from "@anthropic-ai/claude-agent-sdk"
import launch from "cross-spawn"
import { readFileSync } from "node:fs"
import path from "node:path"

// Windows starts an .exe directly but refuses a .cmd or .bat (EINVAL), and npm installs `claude` as a .cmd. Run through
// cmd.exe instead, a stop would end cmd.exe and leave Claude Code running, so a file that only passes the call on is
// followed to the program it starts.

const isScript = (file: string) => /\.(cmd|bat)$/i.test(file)

const MAX_HOPS = 5

/** What npm's own launcher and a one-line one say besides starting the program. */
const PLUMBING =
  /^(@?echo off|goto start|:\w+|set dp0=%~dp0|exit \/b.*|@?setlocal|@?endlocal|call :find_dp0|rem\b.*|::.*)$/i

const START = /^@?(?:call\s+)?"([^"]+\.(?:exe|cmd|bat))"\s+%\*$/i

/** The program a script passes its call on to, or undefined when it does anything more, such as setting a variable. */
export function passesTo(file: string, content: string) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !PLUMBING.test(line))
  const target = lines.length === 1 ? START.exec(lines[0]!)?.[1] : undefined
  if (!target) return
  const expanded = target.replace(/%~?dp0%?/gi, `${path.win32.dirname(file)}\\`)
  // Another variable, or a path from wherever the call was made, is not ours to guess.
  if (expanded.includes("%") || !path.win32.isAbsolute(expanded)) return
  return path.win32.normalize(expanded)
}

const readScript = (file: string) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return
  }
}

/** Follows `file` to the program behind it. A script that can't be followed all the way stays as it is. */
export function program(file: string, read: (file: string) => string | undefined = readScript) {
  let current = file
  for (let hop = 0; hop < MAX_HOPS && isScript(current); hop++) {
    const content = read(current)
    const next = content === undefined ? undefined : passesTo(current, content)
    if (!next) return file
    current = next
  }
  return isScript(current) ? file : current
}

/** How to start a script that couldn't be followed; undefined leaves starting to the SDK. */
export function spawn(executable: string, platform = process.platform): Options["spawnClaudeCodeProcess"] {
  if (platform !== "win32" || !isScript(executable)) return
  return (options: SpawnOptions) => {
    const child = launch(options.command, options.args, {
      cwd: options.cwd,
      env: options.env,
      signal: options.signal,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    })
    if (!child.stdin || !child.stdout) throw new Error("Claude Code started without its input and output")
    return Object.assign(child, { stdin: child.stdin, stdout: child.stdout })
  }
}
