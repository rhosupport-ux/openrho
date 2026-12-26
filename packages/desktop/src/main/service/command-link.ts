import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { Effect, FileSystem, Option } from "effect"
import { loadShellEnv } from "./shell-env"

/**
 * The command in the terminal is a link that follows the engine the app runs (engine-place.ts):
 *
 *   Linux, the Mac   ~/.local/bin/rho -> ai.rhobear.engine/<version>-<arch>/openrho-cli
 *   Windows          ai.rhobear.engine\bin\rho.cmd, and that folder on the person's own PATH
 *
 * A link into the engine folder would break when cli-stages.ts cleans an old version away, so every start renews it.
 * Nothing here asks for administrator rights, writes a shell profile, or copies the engine.
 */

const execFileAsync = promisify(execFile)

// rho: the name people type. Main does not bundle @openrho/util, so it repeats cliName from
// packages/util/src/brand.ts, like service-launch.ts; the test holds them together.
export const commandName = "rho"

/** The Windows link's folder in the shared engine root; cli-stages.ts must leave it alone. */
export const commandLinkFolder = "bin"

/** The first line of our .cmd, and how a file there is known as ours. */
const MARK = "@rem OpenRho command link"

const POWERSHELL = "powershell.exe"

/** What lies where the command should be. */
export type CommandLinkAt =
  | { readonly kind: "nothing" }
  /** A link of ours into the engine folder, or our own .cmd. The target is the engine it points at. */
  | { readonly kind: "ours"; readonly target: string }
  /** A link to a rho command installed somewhere else, which is not ours to touch. */
  | { readonly kind: "own"; readonly target: string }
  /** Somebody else's file. */
  | { readonly kind: "other"; readonly target?: string }

export type CommandLinkPlan =
  | { readonly action: "make" }
  | { readonly action: "renew"; readonly from: string; readonly to: string }
  | { readonly action: "leave"; readonly why: "other" | "own" | "taken" | "not-wanted" }
  | { readonly action: "already" }

export type CommandLinkStatus = {
  readonly command: string
  readonly state: "works" | "own" | "not-yet" | "other" | "removed"
  /** Where our working link is, or where our own install answers. */
  readonly path?: string
  /** The file in the way, for other. */
  readonly blocked?: string
  readonly onPath: boolean
  /** The line the person adds to their shell setup, when the folder is not on their PATH. */
  readonly line?: string
  /** What makes the command work: Add It does "add"; the person adds "path" themselves. */
  readonly fix: "add" | "path" | "none"
}

export type CommandLinkResult = {
  readonly status: CommandLinkStatus
  /** What the person asked for, kept so a later start knows. */
  readonly remember?: "added" | "removed"
}

/** Where the command goes: the person's own bin folder, or beside the engine on Windows. */
export function commandLinkPath(input: { readonly platform: NodeJS.Platform; readonly home: string; readonly root: string }) {
  if (input.platform === "win32") return path.win32.join(input.root, commandLinkFolder, commandName + ".cmd")

  return path.posix.join(input.home, ".local/bin", commandName)
}

/**
 * The tiny Windows command: our mark, then the engine it was made for, then the person's arguments. The path is
 * relative to the .cmd (%~dp0), so a user name cmd.exe cannot spell in its own codepage never breaks the file.
 */
export function cmdFile(link: string, engine: string) {
  const relative = path.win32.relative(path.win32.dirname(link), engine)
  const shown = path.win32.isAbsolute(relative) ? relative.replaceAll("%", "%%") : "%~dp0" + relative.replaceAll("%", "%%")

  return MARK + "\r\n@echo off\r\n\"" + shown + "\" %*\r\n"
}

/** The engine our .cmd runs, or nothing when the file is not ours. */
export function readCmdFile(text: string, link: string) {
  if (!text.startsWith(MARK)) return undefined
  const line = text.split(/\r?\n/).find((item) => item.startsWith("\""))
  const end = line?.lastIndexOf("\"") ?? -1

  if (!line || end <= 0) return undefined

  const target = line.slice(1, end).replaceAll("%%", "%")
  // A function replacement keeps a `$` in the folder literal: replace() would read `$&`, `$$`, `$'` and the
  // dollar-backtick form there as patterns.
  const absolute = target.replace(/^%~dp0/i, () => path.win32.dirname(link) + "\\")

  return path.win32.normalize(absolute)
}

/** The shell line that puts the folder on PATH; the app says it and never writes a profile. */
export function exportLine(folder: string, home: string) {
  const shown = folder === home ? "$HOME" : folder.startsWith(home + "/") ? "$HOME" + folder.slice(home.length) : folder

  return "export PATH=\"" + shown + ":$PATH\""
}

const separator = (platform: NodeJS.Platform) => (platform === "win32" ? ";" : ":")

/** A Windows path is split with Windows rules, also when the tests run on another machine. */
const dirname = (platform: NodeJS.Platform, value: string) =>
  platform === "win32" ? path.win32.dirname(value) : path.posix.dirname(value)

const trimEnd = (value: string) => value.replace(/[\\/]+$/, "")

/** What Windows stores in PATH may name a variable; compare what it means, not how it is spelled. */
const expand = (value: string, env: NodeJS.ProcessEnv) =>
  value.replace(/%([^%]+)%/g, (all, name: string) => env[name] ?? env[name.toUpperCase()] ?? all)

const sameEntry = (a: string, b: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => {
  if (platform !== "win32") return trimEnd(a) === trimEnd(b)

  const windows = (value: string) => trimEnd(expand(value, env).replaceAll("/", "\\")).toLowerCase()

  return windows(a) === windows(b)
}

export function pathHas(
  value: string | undefined,
  folder: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv = process.env,
) {
  return (value ?? "")
    .split(separator(platform))
    .some((entry) => entry !== "" && sameEntry(entry, folder, platform, env))
}

/** The PATH with our folder once, appended last so it never shadows a command the person already had. */
export function pathWith(
  value: string | undefined,
  folder: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!value) return folder

  if (pathHas(value, folder, platform, env)) return value

  const sep = separator(platform)

  return value.endsWith(sep) ? value + folder : value + sep + folder
}

/** The PATH without our folder, every other entry exactly as it was. */
export function pathWithout(
  value: string,
  folder: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv = process.env,
) {
  const sep = separator(platform)
  const entries = value.split(sep)

  if (!entries.some((entry) => entry !== "" && sameEntry(entry, folder, platform, env))) return value

  return entries.filter((entry) => entry === "" || !sameEntry(entry, folder, platform, env)).join(sep)
}

/**
 * The one decision: make it, renew ours, leave it, or it is already right. A file we did not make is never written
 * over, our own separate install is never shadowed, and a person who took the command away does not get it back.
 */
export function planCommandLink(input: {
  readonly platform: NodeJS.Platform
  readonly at: CommandLinkAt
  readonly engine: string
  /** Our command answers from this file, from an install of its own. */
  readonly elsewhere?: string
  readonly takenAway: boolean
  /** Whether the link may be made now: on PATH or its folder exists (Linux), the person pressed Add It (Mac). */
  readonly may: boolean
}): CommandLinkPlan {
  if (input.takenAway) return { action: "leave", why: "taken" }

  if (input.at.kind === "other") return { action: "leave", why: "other" }

  if (input.at.kind === "own") return { action: "leave", why: "own" }

  if (input.elsewhere) return { action: "leave", why: "own" }

  // A link that is already ours follows the engine, also on the Mac before anyone presses the button again.
  if (input.at.kind === "ours")
    return samePath(input.platform, input.at.target, input.engine)
      ? { action: "already" }
      : { action: "renew", from: input.at.target, to: input.engine }

  if (!input.may) return { action: "leave", why: "not-wanted" }

  return { action: "make" }
}

/** What Settings > About says. Pure: the same facts always read the same. */
export function describeCommandLink(input: {
  readonly platform: NodeJS.Platform
  readonly command: string
  readonly path: string
  readonly at: CommandLinkAt
  readonly targetThere: boolean
  readonly onPath: boolean
  readonly removed: boolean
  readonly line?: string
  readonly elsewhere?: string
}): CommandLinkStatus {
  const common = { command: input.command, onPath: input.onPath }
  const good = input.at.kind === "ours" && input.targetThere

  // The file at the link's place is what is in the way, not what a link of somebody else's points at.
  if (input.at.kind === "other") return { ...common, state: "other", blocked: input.path, fix: "none" }

  if (input.at.kind === "own") return { ...common, state: "own", path: input.at.target, fix: "none" }

  if (input.elsewhere) return { ...common, state: "own", path: input.elsewhere, fix: "none" }

  if (good && input.onPath) return { ...common, state: "works", path: input.path, fix: "none" }

  if (good && !input.onPath) {
    if (input.platform === "win32") return { ...common, state: "not-yet", path: input.path, fix: "add" }

    return withLine({ ...common, state: "not-yet", path: input.path, fix: "path" }, input.line)
  }

  // The person took it away: it does not come back by itself. A link that is there anyway is said to be there.
  if (input.removed) return { ...common, state: "removed", fix: "add" }

  if (input.onPath || input.platform === "win32") return { ...common, state: "not-yet", fix: "add" }

  return withLine({ ...common, state: "not-yet", fix: "path" }, input.line)
}

const withLine = (status: CommandLinkStatus, line: string | undefined): CommandLinkStatus =>
  line ? { ...status, line } : status

const samePath = (platform: NodeJS.Platform, a: string, b: string) =>
  platform === "win32"
    ? path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase()
    : a === b

const inside = (root: string, file: string) => {
  const relative = path.relative(root, file)

  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
}

/** A file the shell can run: a regular file with an execute bit. Windows runs by extension, so its branches never ask. */
const runnable = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(file).pipe(Effect.orElseSucceed(() => undefined))

  return info?.type === "File" && (info.mode & 0o111) !== 0
})

/** What lies at the link's place, read without following a link we did not make. */
export const readCommandLink = Effect.fn("CommandLink.read")(function* (input: {
  readonly platform: NodeJS.Platform
  readonly path: string
  readonly root: string
}) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.lstat(input.path).pipe(Effect.orElseSucceed(() => undefined))

  if (!info) return { kind: "nothing" } satisfies CommandLinkAt

  if (input.platform === "win32") {
    const text = yield* fs.readFileString(input.path).pipe(Effect.orElseSucceed(() => ""))
    const target = readCmdFile(text, input.path)

    return target
      ? ({ kind: "ours", target } satisfies CommandLinkAt)
      : ({ kind: "other", target: input.path } satisfies CommandLinkAt)
  }

  if (info.type !== "SymbolicLink") return { kind: "other", target: input.path } satisfies CommandLinkAt

  const link = yield* fs.readLink(input.path).pipe(Effect.orElseSucceed(() => ""))
  const target = path.posix.isAbsolute(link) ? link : path.posix.resolve(path.posix.dirname(input.path), link)

  if (inside(input.root, target)) return { kind: "ours", target } satisfies CommandLinkAt

  const name = path.posix.basename(target)

  // A link to a file that cannot run is not an install that answers: the command is still missing.
  if ((name === commandName || name === "openrho-cli") && (yield* runnable(target)))
    return { kind: "own", target } satisfies CommandLinkAt

  return { kind: "other", target } satisfies CommandLinkAt
})

/** Writes the link, or the .cmd, over our own; nothing else is touched. */
const writeCommandLink = Effect.fn("CommandLink.write")(function* (input: {
  readonly platform: NodeJS.Platform
  readonly path: string
  readonly engine: string
}) {
  const fs = yield* FileSystem.FileSystem
  yield* fs.makeDirectory(dirname(input.platform, input.path), { recursive: true })

  const temp = input.path + "." + process.pid + ".tmp"

  if (input.platform === "win32") {
    yield* fs.writeFileString(temp, cmdFile(input.path, input.engine))
    yield* fs.rename(temp, input.path)

    return { kind: "ours", target: input.engine } satisfies CommandLinkAt
  }

  yield* fs.remove(temp, { force: true }).pipe(Effect.orElseSucceed(() => undefined))
  yield* fs.symlink(input.engine, temp)
  yield* fs.rename(temp, input.path)

  return { kind: "ours", target: input.engine } satisfies CommandLinkAt
})

/** Our command answers from another folder on the PATH: leave it alone and say where. */
const findElsewhere = Effect.fnUntraced(function* (input: {
  readonly platform: NodeJS.Platform
  readonly root: string
  readonly env: NodeJS.ProcessEnv
}) {
  if (input.platform === "win32") return undefined

  const fs = yield* FileSystem.FileSystem

  for (const folder of (input.env.PATH ?? "").split(":")) {
    if (!folder) continue
    const file = path.posix.join(folder, commandName)

    // A copy that lost its execute bit, or a folder of that name, answers nothing; only a file that runs is ours.
    if (!(yield* runnable(file))) continue

    const link = yield* fs.readLink(file).pipe(Effect.orElseSucceed(() => file))
    const target = path.posix.isAbsolute(link) ? link : path.posix.resolve(folder, link)

    return inside(input.root, target) ? undefined : file
  }

  return undefined
})

type UserPath = { readonly ok: boolean; readonly value: string }

const encoded = (script: string) => Buffer.from(script, "utf16le").toString("base64")

const runPowerShell = (script: string, env?: NodeJS.ProcessEnv) => {
  const options = { windowsHide: true, timeout: 15_000 }

  return Effect.tryPromise({
    try: () =>
      execFileAsync(
        POWERSHELL,
        ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(script)],
        env ? { ...options, env } : options,
      ),
    catch: (error) => error,
  })
}

/** Tells the programs that run now that the person's variables changed; the name itself is never kept. */
const TELL_PROGRAMS = "[Environment]::SetEnvironmentVariable('OPENRHO_PATH_CHANGED',$null,'User')"

const OPEN_PATH = "$ErrorActionPreference='Stop'; $k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true)"

/**
 * The person's own PATH, never the machine's, and as written: an entry such as %USERPROFILE%\bin must stay one.
 * PowerShell reads it whole: NSIS strings stop at 1,024 signs, and a long PATH must never be cut (the installer only
 * removes this entry, the same way, when the app goes).
 */
const readUserPath = Effect.fn("CommandLink.readUserPath")(function* () {
  const result = yield* runPowerShell(
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment').GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  ).pipe(Effect.option)

  if (Option.isNone(result)) return { ok: false, value: "" } satisfies UserPath

  // Windows PowerShell 5.1 writes a byte-order mark before redirected output, and a mark at the front would turn the
  // first entry into a path that does not exist. A value an older build wrote that way is read clean, so the next
  // write puts it right.
  return { ok: true, value: result.value.stdout.replace(/^\uFEFF+/, "").replace(/\r?\n$/, "") } satisfies UserPath
})

/** The login shell's PATH, asked again: the app's copy was taken at start, and About is read long after. */
const shellPath = Effect.fnUntraced(function* (shell: string) {
  const env = yield* loadShellEnv(shell)

  return env?.PATH
})

const writeUserPath = (value: string | undefined) =>
  runPowerShell(
    value === undefined
      ? `${OPEN_PATH}; $k.DeleteValue('Path',$false); ${TELL_PROGRAMS}`
      : `${OPEN_PATH}; $k.SetValue('Path',$env:OPENRHO_USER_PATH,[Microsoft.Win32.RegistryValueKind]::ExpandString); ${TELL_PROGRAMS}`,
    value === undefined ? undefined : { ...process.env, OPENRHO_USER_PATH: value },
  ).pipe(
    Effect.tap(() => Effect.logInfo("command folder PATH written", { length: value?.length ?? 0 })),
    Effect.tapError((error) => Effect.logWarning("could not write the person's PATH", { error })),
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  )

/**
 * Reads the place, decides, and does it. "start" runs after the window stands; "add" and "remove" are the person's
 * buttons; "status" only looks. It never fails: a file system that says no leaves the status as it was and a log line.
 */
export const updateCommandLink = Effect.fn("CommandLink.update")(function* (input: {
  readonly mode: "status" | "start" | "add" | "remove"
  readonly platform: NodeJS.Platform
  readonly home: string
  readonly engine: string
  readonly root: string
  readonly env: NodeJS.ProcessEnv
  readonly removed: boolean
  readonly added: boolean
  /** The login shell to ask for the PATH again when About is read; the app's own PATH is fresh at start. */
  readonly shell?: string
}) {
  const fs = yield* FileSystem.FileSystem
  const link = commandLinkPath(input)
  const folder = dirname(input.platform, link)
  const line = input.platform === "win32" ? undefined : exportLine(folder, input.home)
  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  // About is read long after the app started: the person may have added the printed line and opened a new terminal
  // since. Ask the login shell, or the app keeps telling them to add what they have just added. At start the app has
  // just asked it, and Windows keeps the person's PATH in the registry, so neither asks again.
  const probed =
    input.shell && input.mode !== "start" && input.platform !== "win32" ? yield* shellPath(input.shell) : undefined
  // An empty PATH is still the shell's answer: it means nothing runs in the terminal, not that the probe failed.
  const env = probed === undefined ? input.env : { ...input.env, PATH: probed }

  if (input.mode === "remove") {
    const at = yield* readCommandLink({ platform: input.platform, path: link, root: input.root })

    if (at.kind === "ours")
      yield* fs.remove(link, { force: true }).pipe(
        Effect.tapError((error) => Effect.logWarning("could not take the command away", { link, error })),
        Effect.orElseSucceed(() => undefined),
      )

    if (input.platform === "win32") {
      const user = yield* readUserPath()

      if (user.ok && pathHas(user.value, folder, "win32", env))
        yield* writeUserPath(pathWithout(user.value, folder, "win32", env))
    }

    // A folder that refused the removal leaves the link where it was: say what is there, not what was asked for.
    const now = yield* readCommandLink({ platform: input.platform, path: link, root: input.root })
    const gone = now.kind === "nothing"

    const result: CommandLinkResult = {
      status: describeCommandLink({
        platform: input.platform,
        command: commandName,
        path: link,
        at: now,
        targetThere: now.kind === "ours" ? yield* exists(now.target) : false,
        onPath: input.platform === "win32" ? false : pathHas(env.PATH, folder, input.platform, env),
        // A file we did not make stays where it is, and Settings keeps saying whose it is.
        removed: at.kind === "ours" || at.kind === "nothing",
      }),
    }

    // Only a command that is really gone stays away: otherwise the next start must keep it in step.
    return gone ? { ...result, remember: "removed" } : result
  }

  const at = yield* readCommandLink({ platform: input.platform, path: link, root: input.root })
  const user = input.platform === "win32" ? yield* readUserPath() : { ok: true, value: env.PATH ?? "" }
  const onPath = pathHas(user.ok ? user.value : env.PATH, folder, input.platform, env)
  const elsewhere = yield* findElsewhere({ platform: input.platform, root: input.root, env })
  const targetThere = at.kind === "ours" ? yield* exists(at.target) : false

  const may = yield* Effect.gen(function* () {
    if (input.mode === "add") return true

    if (input.platform === "darwin") return input.added

    if (input.platform === "win32") return true

    return onPath || (yield* exists(folder))
  })

  const plan = planCommandLink({
    platform: input.platform,
    at,
    engine: input.engine,
    elsewhere,
    // Add It is the person asking again, which undoes an earlier Take It Away.
    takenAway: input.removed && input.mode !== "add",
    may,
  })

  if (input.mode === "status") {
    return {
      status: describeCommandLink({
        platform: input.platform,
        command: commandName,
        path: link,
        at,
        targetThere,
        onPath,
        removed: input.removed,
        line,
        elsewhere,
      }),
    } satisfies CommandLinkResult
  }

  const written =
    plan.action === "make" || plan.action === "renew"
      ? yield* writeCommandLink({ platform: input.platform, path: link, engine: input.engine }).pipe(
          Effect.tap(() => Effect.logInfo("command link written", { path: link, engine: input.engine })),
          Effect.tapError((error) => Effect.logWarning("could not write the command link", { path: link, error })),
          Effect.option,
        )
      : Option.none<CommandLinkAt>()

  const now = Option.isSome(written) ? written.value : at
  const there = Option.isSome(written) ? true : targetThere

  // Windows keeps the command's folder on the person's own PATH; Add It also repairs a PATH entry that went missing.
  // A person who took the command away is left alone.
  const added =
    plan.action !== "leave" && input.platform === "win32" && now.kind === "ours" && !onPath && user.ok
      ? yield* Effect.gen(function* () {
          const next = pathWith(user.value, folder, "win32", env)

          if (next === user.value) return true

          return yield* writeUserPath(next || undefined)
        })
      : false

  const result = {
    status: describeCommandLink({
      platform: input.platform,
      command: commandName,
      path: link,
      at: now,
      targetThere: there,
      onPath: onPath || added,
      removed: input.removed && input.mode !== "add",
      line,
      elsewhere,
    }),
  } satisfies CommandLinkResult

  return input.mode === "add" ? ({ ...result, remember: "added" } satisfies CommandLinkResult) : result
})
