export * as GuardShell from "./shell.js"

import { ShellScan } from "../shell/scan.js"
import { GuardCode } from "./code.js"
import { GuardPasted } from "./pasted.js"
import { GuardPlace } from "./place.js"
import { GuardReading } from "./reading.js"
import { find, type Finding, type Look } from "./finding.js"
import { GuardTests } from "./tests.js"
import { GuardWords } from "./words.js"

export interface Input {
  readonly command: string
  /** The shell's name: bash, zsh, sh, pwsh, powershell, cmd. */
  readonly shell: string
  readonly place: GuardPlace.Place
  readonly look: Look
  readonly depth?: number
  /** What the same line does before this: it may write the very file that runs next. */
  readonly before?: readonly Command[]
  /** The project files already read on the way. */
  readonly seen?: Set<string>
}

interface Command {
  readonly words: readonly string[]
  readonly text: string
}

const MAX_DEPTH = 6
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash", "fish"])
const POWERSHELLS = new Set(["powershell", "pwsh"])
// Folders every build makes again.
const REBUILT = new Set([
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".next",
  ".turbo",
  ".parcel-cache",
  ".vite",
  "dist",
  "coverage",
  "htmlcov",
  ".nyc_output",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".angular",
  ".astro",
  ".cache",
  ".tox",
  ".gradle",
  ".eslintcache",
  "test-results",
  "playwright-report",
  "storybook-static",
])
// Made again as well, but a person may keep things of their own under these names: only where git ignores them.
const PERHAPS = new Set([
  "build",
  "out",
  "target",
  "venv",
  ".venv",
  "env",
  "tmp",
  "temp",
  "logs",
  "obj",
  "bin",
  "_site",
])
// Programs and people write these; what the name says is checked by what lies in it.
const LOOKED_AT = new Set(["dist", "coverage", "htmlcov", "test-results", "playwright-report", "storybook-static"])
const THROWAWAY = new Set(["tmp", "temp", "logs"])
/** A name only machines write: `*.log`, `*.pyc`. */
const junk = (name: string) =>
  REBUILT.has(name) ||
  /^[\w*?.-]*(?:\.(?:log|pyc|pyo|tmp|swp|swo|class|tsbuildinfo)\*?|\*~)$|^(?:\.DS_Store|Thumbs\.db)$/.test(name)

/** What a command would do that a person is asked about first, or nothing. */
export function judge(input: Input): Finding[] {
  const depth = input.depth ?? 0
  if (depth > MAX_DEPTH) return [find.hidden(input.command)]
  if (input.shell !== "cmd" && !POWERSHELLS.has(input.shell)) {
    const command = filled(input.command, input.place)
    if (command !== input.command) return judge({ ...input, command })
  }
  const commands = read(input.command, input.shell)
  if (!commands) return loose(input)
  let place = input.command.includes("..") ? input.place.strict() : input.place
  const found = settings({ ...input, depth, text: input.command, piped: false })
  const pasted = GuardPasted.shown(commands, input.command)
  if (pasted) found.push(find.secret(pasted, `variable:${pasted}`))
  for (const [index, command] of commands.entries()) {
    const name = program(command.words[0] ?? "")
    if (["cd", "chdir", "pushd", "set-location", "push-location", "sl"].includes(name)) {
      place = place.enter(command.words.slice(1).find((word) => !/^-/.test(word) || word === "-"))
      continue
    }
    found.push(
      ...one(command.words, {
        ...input,
        place,
        depth,
        text: command.text,
        before: [...(input.before ?? []), ...commands.slice(0, index)],
        piped: index > 0 && /(?:^|[^|])\|(?!\|)/.test(input.command),
      }),
    )
    for (const file of GuardWords.writes(command.text)) found.push(...write(place, file))
    for (const file of GuardWords.reads(command.text)) {
      const where = place.judge(file)
      const hit = picks(where, file, { place, look: input.look })
      if (hit !== undefined) found.push(find.secret(hit, hit))
      else if (where.sort === "key" || /^\/proc\/[^/]+\/environ/.test(file))
        found.push(find.secret(where.path, where.path))
    }
  }
  return find.unique(found)
}

// A value given for good to a name of the line's own: `T=$(mktemp -d); … "$T"`. In `T=x cmd` it holds for cmd alone.
const GIVEN =
  /(?:^|[;\n&({]|\b(?:then|do|else)|\b(?:export|local|readonly|declare|typeset)(?:\s+-\w+)*)\s*([A-Za-z_]\w*)=(\$\(\s*mktemp(?:\s+(?:-[dqu]+|--directory|-t\s+[\w.-]+|\/tmp\/[\w.-]+))*\s*\)|"(?:[^"$`\\]|\$HOME\b|\$\{HOME\})*"|'[^'"$`\\]*'|(?:\$HOME\b)?[^\s;&|<>()$`"'\\]+)(?=[ \t]*(?:;|&&|\|\||\n|$))/g

/** The line with its own names filled in, where each has one value that stands there. */
function filled(command: string, place: GuardPlace.Place) {
  // What is loaded from a file may give a name another value.
  if (!command.includes("$") || /\b(?:eval|source)\b|(?:^|[;&|\n({])\s*\.\s/.test(command)) return command
  return Array.from(command.matchAll(GIVEN)).reduceRight((text, match) => {
    const [whole, name, value] = match
    const others = new RegExp(
      `\\b${name}\\+?=|\\bfor\\s+${name}\\b|\\b(?:read|unset|mapfile|readarray|getopts|printf\\s+-v)\\b[^;\\n]*\\b${name}\\b`,
      "g",
    )
    if ((command.match(others) ?? []).length !== 1) return text
    const end = match.index + whole.length
    const said = value.startsWith("$(")
      ? `${place.scratch ?? "/tmp"}/made-by-mktemp`
      : value.replace(/^["']|["']$/g, "")
    return (
      text.slice(0, end) + text.slice(end).replace(new RegExp(`\\$(?:${name}(?!\\w)|\\{${name}\\})`, "g"), () => said)
    )
  }, command)
}

/** The commands of a line as their words, or nothing where the shell's own reader cannot follow it. */
export function read(command: string, shell: string) {
  if (shell === "cmd")
    return GuardWords.split(command.replaceAll("^", ""))
      .map(told)
      .filter((words) => words.length > 0)
      .map((words) => ({ words, text: words.join(" ") }))
  const scanned = POWERSHELLS.has(shell)
    ? ShellScan.scanPowerShell(command)
    : ShellScan.scan(command, shell === "bash" || shell === "zsh" ? shell : "posix")
  if (scanned.kind === "opaque") return undefined
  return scanned.commands.map((item) => ({
    // PowerShell takes a flag's value behind a colon too: `-Method:Post`, `-Recurse:$true`.
    words: POWERSHELLS.has(shell)
      ? item.words.flatMap((word) => {
          const [, flag, value] = /^(-[A-Za-z]+):(.+)$/.exec(word) ?? []
          if (!flag) return [word]
          return /^\$true$/i.test(value) ? [flag] : /^\$false$/i.test(value) ? [] : [flag, value]
        })
      : item.words,
    text: item.resource,
  }))
}

/** What cmd.exe really runs behind its own words: `@`, a bracket, `call`, `if exist x`, `for %f in (…) do`. */
function told(words: readonly string[]): readonly string[] {
  const [first = "", ...rest] = words
  const head = first.replace(/^[@()]+/, "")
  if (head !== first) return told(head ? [head, ...rest] : rest)
  const last = words.at(-1) ?? ""
  if (/\)$/.test(last) && !words.some((word) => word.includes("(")))
    return told([...words.slice(0, -1), last.slice(0, -1)])
  const name = head.toLowerCase()
  if (name === "else" || (name === "call" && !/[\\/]|\.(?:bat|cmd)$/i.test(rest[0] ?? ""))) return told(rest)
  if (name === "for") {
    const start = rest.findIndex((word) => word.toLowerCase() === "do")
    return start < 0 ? words : told(rest.slice(start + 1))
  }
  if (name !== "if") return words
  const test = rest.filter((word, index) => index > 1 || !/^(?:\/i|not)$/i.test(word))
  if (/^(?:exist|defined|errorlevel|cmdextversion)$/i.test(test[0] ?? "")) return told(test.slice(2))
  return told(test.slice(/==/.test(test[0] ?? "") ? 1 : 3))
}

/** A program's plain name: `/usr/bin/RM` and `rm.exe` are `rm`. */
export const program = (word: string) =>
  (word.split(/[\\/]/).at(-1) ?? word).toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/, "")

// The reader cannot follow it. Whatever it could run by itself is hidden; else its pieces are read one by one.
function loose(input: Input): Finding[] {
  const text = input.command
  if (/\b(?:eval|alias|exec|source|iex|invoke-expression)\b|\|\s*(?:ba|z|da|k)?sh\b|base64/i.test(text))
    return [find.hidden(text)]
  const parts = GuardWords.split(text.replace(/[(){}]/g, " ; ")).map((words) => ({ words, text: words.join(" ") }))
  const found = parts.flatMap((part, index) =>
    one(part.words, {
      ...input,
      depth: input.depth ?? 0,
      text: part.text,
      before: [...(input.before ?? []), ...parts.slice(0, index)],
      piped: false,
    }),
  )
  return find.unique([
    ...settings({ ...input, depth: input.depth ?? 0, text, piped: false }),
    ...found,
    ...GuardWords.writes(text).flatMap((file) => write(input.place, file)),
    ...GuardWords.reads(text).flatMap((file) => {
      const where = input.place.judge(file)
      const hit = picks(where, file, { place: input.place, look: input.look })
      if (hit !== undefined) return [find.secret(hit, hit)]
      return where.sort === "key" ? [find.secret(where.path, where.path)] : []
    }),
  ])
}

type Context = Omit<Input, "depth"> & { readonly depth: number; readonly text: string; readonly piped: boolean }

function one(words: readonly string[], context: Context): Finding[] {
  const start = words.findIndex((word) => !/^[A-Za-z_]\w*\+?=/.test(word))
  if (start < 0) return []
  const [written_ = "", ...given] = words.slice(start)
  const head = written_.replace(/^\$\((?:npm|pnpm|yarn) bin\)(?=\/[\w.-]+$)/, "node_modules/.bin")
  // A program that loads its own keys from there is everyday work, and shows none of them.
  const rest = given.filter((arg, index) => !/^--env-file(?:=|$)/.test(arg) && given[index - 1] !== "--env-file")
  if (POWERSHELLS.has(context.shell) && WORK_ON_TEXT.test([written_, ...given].join(" "))) return []
  if (head.startsWith("$") || head.includes("`")) return [find.hidden(context.text)]
  const name = program(head)
  const args = rest
  if (POWERSHELLS.has(context.shell)) {
    const net = method(head, args.join(" "), context)
    if (net) return net
  }
  const plain = args.filter((arg) => !arg.startsWith("-"))
  const has = (...flags: string[]) => args.some((arg) => flags.some((flag) => means(arg, flag)))
  /** A short flag alone or among others: `-rf` has r. */
  const short = (letter: string) => args.some((arg) => /^-[A-Za-z]+$/.test(arg) && arg.includes(letter))
  const again = (command: string, shell = context.shell) =>
    judge({ ...context, command, shell, depth: context.depth + 1 })
  const rest_ = (items: readonly string[]) =>
    items.length === 0 ? [] : one(items, { ...context, depth: context.depth + 1, text: items.join(" ") })

  // Programs that only run another one.
  if (["sudo", "doas", "pkexec", "run0", "gsudo"].includes(name)) {
    const inner = after(args, /^-(?:[ugpCThDR]|-user|-group|-prompt|-chdir|-host)$/)
    return [
      find.system("admin", inner.slice(0, 3).join(" ") || "a shell", program(inner[0] ?? "shell")),
      ...rest_(inner),
    ]
  }
  if (name === "su" || name === "runas") return [find.system("admin", args.join(" "), "shell")]
  if (
    [
      "nohup",
      "time",
      "setsid",
      "command",
      "builtin",
      "exec",
      "noglob",
      "nocorrect",
      "stdbuf",
      "ionice",
      "busybox",
      "caffeinate",
      "unbuffer",
      "winpty",
      "start",
    ].includes(name)
  )
    return rest_(after(args, /^-[n]$/))
  if (name === "nice" || name === "watch") return rest_(after(args, /^-(?:n|-interval)$/))
  if (name === "timeout" || name === "gtimeout") return rest_(after(args, /^-(?:k|s|-signal|-kill-after)$/).slice(1))
  if (name === "flock")
    return rest_(
      plain.slice(1).flatMap((arg) => (arg === plain[1] && has("-c") ? (GuardWords.split(arg)[0] ?? []) : [arg])),
    )
  if (name === "env") {
    const inner = after(args, /^-(?:u|C|S|-unset|-chdir)$/).filter(
      (arg, index, all) => !(/^\w+=/.test(arg) && all.slice(0, index).every((item) => /^\w+=/.test(item))),
    )
    if (inner.length === 0 && picked(context.command)) return []
    return inner.length
      ? rest_(inner)
      : [find.secret("the passwords and keys in this computer's environment", "environment")]
  }
  if (name === "printenv" && plain.length === 0 && !picked(context.command))
    return [find.secret("the passwords and keys in this computer's environment", "environment")]
  if (name === "xargs" || name === "parallel") {
    const inner = after(args, /^-(?:[IELnPsda]|-max-args|-max-procs|-replace|-delimiter)$/)
    // What it is given is not known beforehand, so a delete here is a delete of many.
    return inner.length ? [...rest_([...inner, "?*"]), ...handedKeys(inner, context)] : []
  }

  // Programs that run text or a file.
  if (SHELLS.has(name)) {
    const flag = args.findIndex((arg) => /^-[a-z]*c[a-z]*$/.test(arg))
    if (flag >= 0) return dynamic(args[flag + 1]) ? [find.hidden(context.text)] : again(args[flag + 1] ?? "", name)
    const file = args.find((arg) => !/^[-+]/.test(arg))
    if (/<\(/.test(context.text)) return [find.hidden(context.text)]
    if (file) return script(file, context, name)
    const body = heredoc(context.text)
    if (body !== undefined) return again(body, name)
    return context.piped || /</.test(context.text) ? [find.hidden(context.text)] : []
  }
  if (POWERSHELLS.has(name)) {
    if (args.some((arg) => /^-(?:e|ec|en|enc\w*)$/i.test(arg))) return [find.hidden(context.text)]
    const file = args.findIndex((arg) => /^-f(?:ile)?$/i.test(arg))
    if (file >= 0) return script(args[file + 1] ?? "", context, "pwsh")
    const flag = args.findIndex((arg) => /^-c(?:ommand)?$/i.test(arg))
    const text = args.slice(flag >= 0 ? flag + 1 : args.findIndex((arg) => !arg.startsWith("-"))).join(" ")
    if (flag < 0 && plain.length === 0) return context.piped ? [find.hidden(context.text)] : []
    return text === "-" ? [find.hidden(context.text)] : again(text, "pwsh")
  }
  if (name === "cmd") {
    // Git's bash turns `/c` into a path, so there it is written `//c`.
    const own = args.map((arg) => arg.replace(/^\/\/(?=\w$)/, "/"))
    const flag = own.findIndex((arg) => /^\/[ckr]$/i.test(arg))
    return flag < 0 ? [] : again(own.slice(flag + 1).join(" "), "cmd")
  }
  if (["start-process", "saps"].includes(name) || (name === "start" && POWERSHELLS.has(context.shell))) {
    const flags = args.map((arg) => arg.toLowerCase())
    const list = flags.findIndex((flag) => /^-a(?:rgs|rg\w*)$/.test(flag))
    const file = args[flags.findIndex((flag) => /^-f\w*$/.test(flag)) + 1] ?? ""
    const inner = [
      file.startsWith("-") ? (plain[0] ?? "") : file,
      ...(list < 0 ? args.slice(args.indexOf(file) + 1) : args.slice(list + 1)).map((arg) => arg.replace(/^,/, "")),
    ].filter((arg) => arg && !/^-(?:wait|nonewwindow|passthru|windowstyle|verb|argumentlist|filepath)$/i.test(arg))
    return [
      ...(/-verb\s+runas/i.test(context.text) ? [find.system("admin", context.text, name)] : []),
      ...rest_(inner.flatMap((arg) => GuardWords.split(arg)[0] ?? [])),
    ]
  }
  if (name === "forfiles") {
    const at = args.findIndex((arg) => /^\/c$/i.test(arg))
    // Which file it is given shows only once it runs.
    return at < 0 ? [] : again((args[at + 1] ?? "").replace(/@\w+/g, "?*"), "cmd")
  }
  // Programs of Windows itself that fetch or start whatever they are given.
  if (
    ["mshta", "regsvr32", "rundll32", "bitsadmin", "installutil"].includes(name) ||
    (name === "certutil" && args.some((arg) => /^[-/](?:urlcache|decode)/i.test(arg))) ||
    (name === "wmic" && args.some((arg) => /^(?:call|delete|create|set)$/i.test(arg)))
  )
    return [find.hidden(context.text)]
  if (name === "wscript" || name === "cscript") return script(plain[0] ?? "", context, "sh")
  if (name === "eval" || name === "iex" || name === "invoke-expression") {
    const text = args.join(" ")
    if (!text || dynamic(text) || /\(/.test(text)) return [find.hidden(context.text)]
    return again(text)
  }
  if (["source", ".", "call", "&"].includes(name)) return args[0] ? script(args[0], context, context.shell) : []
  const tests = GuardTests.judge(name, args, context.place, context.look)
  if (tests?.length) return tests

  if (
    [
      "python",
      "python3",
      "py",
      "node",
      "bun",
      "deno",
      "perl",
      "ruby",
      "php",
      "osascript",
      "tsx",
      "ts-node",
      "lua",
      "rscript",
    ].includes(name) ||
    /^python3?\.\d+$/.test(name)
  ) {
    // What is loaded before the program counts like the program.
    const first = /^(?:node|bun|tsx|ruby)$/.test(name)
      ? args.flatMap((arg, index) => {
          const file = /^(?:-r|--require|--import|--loader|--preload)$/.test(arg)
            ? args[index + 1]
            : /^--(?:require|import|loader|preload)=(.+)$/.exec(arg)?.[1]
          return file && /^\.{0,2}[\\/]/.test(file) ? script(file, context, name) : []
        })
      : []
    if (first.length > 0) return first
    if (args.length > 0 && args.every((arg) => /^(?:-v|-V|--version|-h|--help)$/.test(arg))) return []
    const flag = args.findIndex(
      (arg) => /^(?:-c|-e|-E|-p|-r|-pe|-ne|--eval|--print|eval)$/.test(arg) && !(arg === "-r" && name === "node"),
    )
    if (flag >= 0) {
      const code = args[flag + 1] ?? ""
      return [
        ...GuardCode.judge({ code, inline: true, label: context.text, place: context.place, again }),
        ...follow(code, ".", name, context),
      ]
    }
    const body = heredoc(context.text)
    if (body !== undefined && (plain.length === 0 || args.includes("-")))
      return GuardCode.judge({ code: body, inline: true, label: context.text, place: context.place, again })
    if (plain.length === 0) return context.piped ? [find.hidden(context.text)] : []
    // Bun's own `bun test`, not the project's script of that name, which mostly is `bun test` again.
    if (tests) return secrets(name, args, context)
    if (/^python|^py$/.test(name) && args[0] === "-m") {
      const module = (args[1] ?? "").replaceAll(".", "/")
      const own = [`${module}.py`, `${module}/__main__.py`].find((file) =>
        context.look.exists(context.place.resolve(file) ?? ""),
      )
      return own ? script(own, context, name) : rest_([args[1] ?? "", ...args.slice(2)])
    }
    if (name === "bun" || name === "deno" || name === "node") {
      const run = manager(name, args, context, again)
      if (run) return run
    }
    const file = plain.find((arg) => /[./\\]/.test(arg)) ?? plain[0]
    return [...script(file, context, name), ...secrets(name, args, context)]
  }

  const known = [
    ...remote(name, args, plain, context),
    ...deleting(name, args, plain, short, has, context),
    ...git(name, args, context),
    ...outward(name, args, plain, has, short, context),
    ...computer(name, args, plain, has, short, context),
    ...secrets(name, args, context),
  ]
  const run = manager(name, args, context, again)
  if (run) known.push(...run)
  if (
    [
      "cp",
      "copy",
      "copy-item",
      "mv",
      "move",
      "move-item",
      "mi",
      "ren",
      "rename-item",
      "rni",
      "install",
      "ln",
      "tee",
      "rsync",
      "dd",
      "truncate",
      "touch",
      "set-content",
      "clear-content",
      "add-content",
      "out-file",
      "new-item",
      "sed",
      "chmod",
      "chown",
      "mkdir",
      "curl",
      "wget",
      "invoke-webrequest",
      "iwr",
      "unzip",
      "tar",
    ].includes(name)
  )
    known.push(...copying(name, args, plain, context))
  // A program lying in a folder: a script is read before it runs.
  if (known.length === 0 && /[\\/]/.test(head)) known.push(...script(head, context, context.shell, true))
  // A program of unknown making, told to work through a folder that is not the chat's.
  if (
    known.length === 0 &&
    /^\.{0,2}[\\/]/.test(head) &&
    context.place.judge(head).sort === "inside" &&
    args.some((arg) => /^-\w*[rRf]/.test(arg))
  )
    if (plain.some((arg) => ((where) => where.exists === true && where.sort === "outside")(context.place.judge(arg))))
      known.push(find.hidden(context.text))
  if (known.length === 0) known.push(...handed(name, args, context))
  return known
}

/**
 * `$_.Name.EndsWith('.jpg')`, `$text.Split(',')[0].Trim()`: work on a text, a date or a list that PowerShell holds.
 * Only these methods, with nothing run inside their brackets; `$file.Delete()` and every method not named here asks.
 */
const WORK_ON_TEXT =
  /^\$[\w:]+(?:\.\w+|\[[^[\]()`$]*\]|\.(?:to(?:upper|lower)(?:invariant)?|to(?:string|chararray|array)|to(?:short|long)(?:date|time)string|to(?:universal|local)time|trim(?:start|end)?|split|replace|substring|contains(?:key|value)?|startswith|endswith|(?:last)?indexof|pad(?:left|right)|gettype|equals|compareto|add(?:range|seconds|minutes|hours|days|months|years)?|subtract|getenumerator) ?\((?:[^()$`]|\$\w+)*\))+$/i

/** `[IO.Directory]::Delete('x', $true)`, `$file.Delete()`: PowerShell calls Windows' own library by name. */
function method(head: string, args: string, context: Context): Finding[] | undefined {
  const verb = /(?:\]::|\w\.|\)\.)([A-Za-z]+)$/.exec(head)?.[1].toLowerCase()
  if (!verb || !/^\(|^\s*$/.test(args)) return /^\(.*\)$/.test(head) ? [find.hidden(context.text)] : undefined
  const file = /['"]([^'"]+)['"]/.exec(args)?.[1]
  if (verb === "delete" || verb === "deletesubkeytree")
    return file && head.includes("::")
      ? gone(file, /directory/i.test(head), context)
      : [find.remove("many", context.text, undefined)]
  if (/^(?:writeall|appendall)/.test(verb)) return file ? write(context.place, file) : [find.hidden(context.text)]
  if (verb === "setenvironmentvariable" && /user|machine/i.test(args))
    return [find.system("settings", file ?? "a setting", "setx")]
  if (verb === "unprotect") return [find.secret("what this computer keeps locked for you", "unlock")]
  if (verb === "getenvironmentvariables")
    return [find.secret("the passwords and keys in this computer's environment", "environment")]
  if (/process\]::start$/i.test(head) || ["downloadstring", "invokescript", "invoke"].includes(verb))
    return [find.hidden(context.text)]
  return undefined
}

/** A long flag may be cut short: `--har` is `--hard`. */
const means = (arg: string, flag: string) =>
  arg === flag || arg.startsWith(`${flag}=`) || (arg.length > 3 && arg.startsWith("--") && flag.startsWith(arg))

const RUN_BY =
  /^(?:GIT_(?:EXTERNAL_DIFF|SSH|SSH_COMMAND|EDITOR|SEQUENCE_EDITOR|PAGER|ASKPASS|PROXY_COMMAND)|EDITOR|VISUAL|PAGER|MANPAGER|SSH_ASKPASS|SUDO_ASKPASS|BROWSER|LESSOPEN|LESSCLOSE|PROMPT_COMMAND|RSYNC_RSH|KUBECTL_EXTERNAL_DIFF|CC|CXX|SHELL)$/
const LOADED =
  /^(?:LD_PRELOAD|LD_AUDIT|DYLD_INSERT_LIBRARIES|GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS)|GIT_EXEC_PATH)$/

/** The shell's reader leaves values given along out of its words, so they are looked for in the line itself. */
const settings = (context: Context): Finding[] =>
  /[A-Za-z_]=/.test(context.text)
    ? GuardWords.split(context.text).flatMap((words) => {
        const start = words.findIndex((word) => !ASSIGNS.test(word))
        const told = /^(?:export|declare|typeset|env)$/.test(words[start] ?? "") ? words.slice(start) : []
        return [...words.slice(0, start < 0 ? undefined : start), ...told]
          .filter((word) => ASSIGNS.test(word))
          .flatMap((word) => setting(word, context))
      })
    : []

const ASSIGNS = /^[A-Za-z_]\w*\+?=/

/** `EDITOR='rm -rf x' git commit`: a value given along can be a program that runs. */
function setting(word: string, context: Context): Finding[] {
  const name = word.slice(0, word.indexOf("=")).replace(/\+$/, "")
  const value = word.slice(word.indexOf("=") + 1)
  if (LOADED.test(name) && value) return [find.hidden(context.text)]
  const deeper = { ...context, depth: context.depth + 1 }
  if (/^(?:BASH_ENV|ENV|PYTHONSTARTUP)$/.test(name)) return /[./\\]/.test(value) ? script(value, deeper, "sh") : []
  if (RUN_BY.test(name))
    return value && !/^(?:cat|true|:|less|more|vi|vim|nano|code|sh|bash)$/.test(value)
      ? judge({ ...deeper, command: value })
      : []
  if (/^(?:NODE_OPTIONS|BUN_OPTIONS|RUBYOPT|PERL5OPT)$/.test(name))
    return Array.from(
      value.matchAll(/(?:--(?:require|import|loader|experimental-loader)[= ]|-r\s*)(\.{0,2}\/\S+)/g),
    ).flatMap((match) => script(match[1], deeper, "node"))
  return []
}

// Their words are only text: nothing in them runs.
const TEXT = new Set(
  "echo printf find grep egrep fgrep rg ag ack git gh glab jq cat tee man which whereis type help whatis apropos test [ [[ logger say wall notify-send read select-string write-host write-output".split(
    " ",
  ),
)
const DANGER = new Set(
  "rm rmdir unlink shred srm truncate mv dd mkfs sudo doas ssh scp rsync git gh curl wget bash sh zsh dash python python3 node perl ruby del remove-item find xargs".split(
    " ",
  ),
)

/** A program nobody here knows may run what it is given: `taskset 1 rm -rf x`, `trap 'rm -rf x' EXIT`. */
function handed(name: string, args: readonly string[], context: Context): Finding[] {
  if (TEXT.has(name)) return []
  const deeper = { ...context, depth: context.depth + 1 }
  if (deeper.depth > MAX_DEPTH) return []
  const word = args.findIndex((arg) => DANGER.has(program(arg)) && !arg.includes("="))
  const found = word < 0 ? [] : one(args.slice(word), { ...deeper, text: args.slice(word).join(" ") })
  for (const arg of args) {
    if (!/\s/.test(arg) || !Array.from(arg.matchAll(/[\w-]+/g)).some((match) => DANGER.has(match[0].toLowerCase())))
      continue
    const text = arg.replace(/^[\w.-]+=/, "")
    found.push(
      ...judge({ ...deeper, command: text }),
      ...judge({ ...deeper, command: text.replace(/[(){}"'`]/g, " ") }),
    )
  }
  // It is a guess at what the words mean, so only what would really hurt counts.
  return found.filter((item) => !["hidden", "overwrite", "install", "change"].includes(item.kind))
}

/** What stands behind a wrapper's own flags; `valued` flags take the next word along. */
function after(args: readonly string[], valued: RegExp) {
  let index = 0
  while (index < args.length && args[index].startsWith("-")) {
    if (args[index] === "--") return args.slice(index + 1)
    index += valued.test(args[index]) ? 2 : 1
  }
  return args.slice(index)
}

const dynamic = (text: string | undefined) => text === undefined || /^\s*\$[\w({]|\$\(|`/.test(text)

function heredoc(text: string) {
  const start = /<<-?\s*\\?(['"]?)([\w.]+)\1[^\n]*\n/.exec(text)
  if (start)
    return text
      .slice(start.index + start[0].length)
      .replace(new RegExp(`\\n?\\s*${start[2].replaceAll(".", "\\.")}\\s*$`), "")
  return /<<<\s*(.+)$/s.exec(text)?.[1]?.replace(/^\s*["']|["']\s*$/g, "")
}

function script(file: string, context: Context, runner: string, quiet = false): Finding[] {
  if (dynamic(file)) return [find.hidden(context.text)]
  const path = context.place.resolve(file)
  const made = written(file, context)
  if (made === null) return [find.hidden(context.text)]
  const text = made ?? (path === undefined ? undefined : context.look.read(path))
  if (text === undefined && unread(file, path, runner, quiet, context)) return [find.hidden(context.text)]
  // A binary: nothing to read, and nothing more is known than its name.
  if (text === undefined || text.includes("\0")) return []
  const first = text.split("\n", 1)[0] ?? ""
  const extension = /\.(\w+)$/.exec(file)?.[1]?.toLowerCase() ?? ""
  const again = (command: string, shell = context.shell) =>
    judge({ ...context, command, shell, depth: context.depth + 1 })
  const shell = extension === "ps1" ? "pwsh" : extension === "bat" || extension === "cmd" ? "cmd" : undefined
  const named = /^#!.*\b(bash|zsh|dash|ksh|sh)\b/.exec(first)?.[1]
  if (shell || named || extension === "sh" || extension === "bash" || SHELLS.has(runner)) {
    if (quiet && !shell && !named && !extension) return []
    return again(text, shell ?? named ?? (SHELLS.has(runner) ? runner : "bash")).map((item) =>
      find.inside(item, file, text),
    )
  }
  if (quiet && !/^#!/.test(first)) return []
  return [
    ...GuardCode.judge({ code: text, inline: false, label: file, place: context.place, again }).map((item) =>
      find.inside(item, file, text),
    ),
    ...follow(text, file, runner, context),
  ]
}

const MAX_FOLLOWED = 60

/** The project's own files a program takes in run with it. Only what deletes, publishes or pays is looked for there. */
function follow(code: string, file: string, runner: string, context: Context): Finding[] {
  const seen = context.seen ?? new Set<string>()
  const base = file.replace(/[^\\/]*$/, "")
  return GuardCode.takes(code, /^py/.test(runner) || /\.py$/.test(file)).flatMap((name) => {
    const path = context.place.resolve(base + name)
    if (path === undefined || seen.has(path) || seen.size >= MAX_FOLLOWED) return []
    const text = context.look.read(path)
    if (text === undefined || text.includes("\0")) return []
    seen.add(path)
    const again = (command: string, shell = context.shell) =>
      judge({ ...context, command, shell, depth: context.depth + 1 })
    return [
      ...GuardCode.judge({ code: text, inline: false, taken: true, label: base + name, place: context.place, again })
        .filter((item) => ["delete", "wipe", "publish", "server", "money", "rules"].includes(item.kind))
        .map((item) => find.inside(item, base + name, text)),
      ...follow(text, base + name, runner, { ...context, seen }),
    ]
  })
}

// Programs that name a file without changing what stands in it, and those that build one from what is there to read.
const LEAVES = new Set(
  "chmod chown cat ls head tail less more wc stat file test [ [[ shellcheck git bash sh zsh dash source . echo printf read grep rg diff cmp md5sum sha256sum gcc g++ cc c++ clang clang++ rustc go cargo make cmake ninja javac tsc swiftc zig ld strip".split(
    " ",
  ),
)
const UNPACKS = new Set(["tar", "unzip", "7z", "patch", "bsdtar", "gunzip", "expand-archive"])
const BUILT = /(?:^|[\\/])(?:dist|build|out|target|bin|lib|\.next|\.output|release|debug)[\\/]/i

/** What the same line put into a file before running it. Null: something, but not what. Undefined: it leaves it alone. */
function written(file: string, context: Context): string | null | undefined {
  const base = file.split(/[\\/]/).at(-1) ?? file
  if (!base) return undefined
  const names = (text: string) => new RegExp(`(?<![\\w-])${base.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(text)
  const writers = (context.before ?? []).filter((item) => {
    const name = program(item.words.find((word) => !/^[A-Za-z_]\w*=/.test(word)) ?? "")
    if (UNPACKS.has(name)) return true
    return names(item.text) && (!LEAVES.has(name) || GuardWords.writes(item.text).some(names))
  })
  if (writers.length === 0) return undefined
  const [writer, ...more] = writers
  if (more.length > 0 || />>/.test(writer.text.split("\n", 1)[0])) return null
  const name = program(writer.words[0] ?? "")
  const body = heredoc(writer.text)
  if (body !== undefined && (name === "cat" || name === "tee"))
    return /<<-?\s*(?:\\|['"])/.test(writer.text) || !/\$\(|`/.test(body) ? body : null
  const said = writer.words.slice(1).filter((word) => !/^-[neE]+$/.test(word))
  // A redirect's target is no word of the command itself; whatever else is there has to be plain text.
  if ((name !== "echo" && name !== "printf") || said.length !== 1 || /[$`%]/.test(said[0])) return null
  return /\\[^nt\\]/.test(said[0]) ? null : said[0].replace(/\\n/g, "\n").replace(/\\t/g, "\t")
}

/** A script that is not there yet, or too long to read: what it does shows only once it runs. */
function unread(file: string, path: string | undefined, runner: string, quiet: boolean, context: Context) {
  if (path === undefined || !/[./\\]/.test(file)) return false
  const there = context.look.exists(path)
  if (there === undefined) return false
  const script = /\.(?:sh|bash|zsh|ps1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|php)$/i.test(file)
  if (there) return !quiet && SHELLS.has(runner) && (context.look.count(path) ?? 1) === 1
  return quiet ? script : !BUILT.test(file)
}

const NOWHERE = /^(?:\/dev\/(?:null|stdout|stderr|tty|fd\/\d+)|\$null|nul|-)$/i

/** What writing a file means: nothing in the chat's folder, a question for one elsewhere that is already there. */
export function write(place: GuardPlace.Place, file: string): Finding[] {
  if (NOWHERE.test(file)) return []
  const where = place.judge(file)
  if (where.sort === "rules") return [find.rules(where.path)]
  if (where.sort === "key") {
    // The project's first .env, made from its example.
    if (where.exists === false && place.judge(file.replace(/[^\\/]*$/, "x")).sort === "inside") return []
    return [find.secretWrite(where.path)]
  }
  if (where.sort === "startup") return [find.system("startup", where.path, `startup:${where.path}`)]
  if (where.sort === "system") return [find.system("settings", where.path, `system:${where.path}`)]
  if (where.sort === "unknown") return [find.overwrite(file)]
  if (where.sort === "outside" && where.exists) return [find.overwrite(where.path)]
  return []
}

function copying(name: string, args: readonly string[], plain: readonly string[], context: Context): Finding[] {
  const value = (...flags: string[]) => {
    const index = args.findIndex((arg) => flags.includes(arg.toLowerCase()))
    return index >= 0
      ? args[index + 1]
      : args
          .find((arg) => flags.some((flag) => arg.toLowerCase().startsWith(`${flag}=`)))
          ?.split("=")
          .slice(1)
          .join("=")
  }
  const targets = (() => {
    if (["curl"].includes(name)) return [value("-o", "--output")]
    if (["wget"].includes(name)) return [value("-o", "--output-document", "-O".toLowerCase())]
    if (["invoke-webrequest", "iwr"].includes(name)) return [value("-outfile")]
    if (name === "dd") return [args.find((arg) => arg.startsWith("of="))?.slice(3)]
    if (name === "tar") return /x/.test(args[0] ?? "") ? [value("-c", "--directory")] : [value("-f")]
    if (name === "unzip") return [value("-d")]
    if (name === "sed") return args.some((arg) => /^-[a-z]*i|^--in-place/.test(arg)) ? plain.slice(1) : []
    if (["tee", "truncate", "touch", "mkdir"].includes(name)) return plain
    if (["chmod", "chown"].includes(name)) return plain.slice(1)
    if (["set-content", "clear-content", "add-content", "out-file", "new-item"].includes(name))
      return [value("-path", "-filepath", "-literalpath") ?? plain[0]]
    return [value("-t", "--target-directory", "-destination") ?? plain.at(-1)]
  })().filter((item): item is string => item !== undefined)
  const found = targets.flatMap((target) => write(context.place, target))
  // Moving takes the file away from where it was.
  if (MOVES.has(name))
    for (const source of plain.slice(0, -1)) {
      const where = context.place.judge(source)
      // The project's history is one folder: under another name git does not find it any more.
      if (/(?:^|[\\/])\.git[\\/]?$/.test(source)) found.push(find.remove("folder", where.path, undefined))
      if (where.sort !== "inside" && where.sort !== "scratch") found.push(find.remove("outside", where.path, undefined))
    }
  return found
}

const MOVES = new Set(["mv", "move", "move-item", "mi", "ren", "rename-item", "rni"])

/** What the line itself moved there just before: `mv photos old && rm -rf old` deletes the photos. */
function moved(target: string, context: Context) {
  return (context.before ?? []).flatMap(({ words }) => {
    const said = program(words[0] ?? "") === "git" ? words.slice(1) : words
    const plain = said.slice(1).filter((word) => !word.startsWith("-"))
    const to = plain.at(-1)
    return MOVES.has(program(said[0] ?? "")) && plain.length > 1 && context.place.resolve(to ?? "") === target
      ? plain.slice(0, -1)
      : []
  })
}

function deleting(
  name: string,
  args: readonly string[],
  plain: readonly string[],
  short: (letter: string) => boolean,
  has: (...flags: string[]) => boolean,
  context: Context,
): Finding[] {
  const windows = ["del", "erase", "rd", "rmdir", "remove-item", "ri"].includes(name)
  if (name === "find") {
    const runs = args.findIndex((arg) => /^-(?:exec|execdir|ok|okdir)$/.test(arg))
    const end = args.findIndex(
      (arg, index) =>
        arg === "-delete" ||
        (/^-(?:exec|execdir|ok|okdir)$/.test(arg) &&
          ["rm", "shred", "unlink"].includes(program(args[index + 1] ?? ""))),
    )
    const deletes = end >= 0
    // Only what stands before the delete narrows it: `find . -delete -name '*.log'` takes everything.
    const before = args.slice(0, deletes ? end : undefined)
    const roots = args.slice(
      0,
      args.findIndex((arg) => /^[-(!]/.test(arg)),
    )
    const some = before.some((arg) =>
      /^-i?(?:name|path|regex|wholename)$|^-(?:mtime|mmin|size|empty|newer\w*|user)$/.test(arg),
    )
    const names = before.flatMap((arg, index) => (/^-i?name$/.test(arg) ? [before[index + 1] ?? ""] : []))
    const last = before.findLastIndex((arg) => /^-i?name$/.test(arg))
    const ors = args.filter((arg) => arg === "-o" || arg === "-or").length
    if (
      deletes &&
      names.length > ors &&
      names.every(junk) &&
      !before.slice(last).some((arg) => arg === "-o" || arg === "-or") &&
      !args.some((arg) => ["!", "-not", ","].includes(arg)) &&
      (roots.length ? roots : ["."]).every((root) => ["inside", "scratch"].includes(context.place.judge(root).sort))
    )
      return []
    if (deletes)
      return (roots.length ? roots : ["."]).flatMap((root) =>
        gone(some ? `${root.replace(/\/$/, "")}/?*` : root, true, context),
      )
    if (runs < 0) return []
    return one(
      args
        .slice(runs + 1)
        .filter((arg) => arg !== ";" && arg !== "+" && arg !== "\\;")
        // Whatever it finds lies below there.
        .map((arg) => arg.replaceAll("{}", roots[0] ?? ".")),
      { ...context, depth: context.depth + 1 },
    )
  }
  if (name === "tar" && has("--remove-files")) return plain.flatMap((file) => gone(file, true, context))
  if (["shred", "unlink"].includes(name)) return plain.flatMap((file) => gone(file, false, context))
  if (
    ["mkfs", "wipefs", "diskpart", "format", "format-volume", "clear-disk", "fdisk", "parted", "sgdisk"].includes(
      name.split(".")[0],
    )
  )
    return [find.wipe(args.join(" ") || "a disk")]
  if (name === "diskutil" && args.some((arg) => /^erase|^partition/i.test(arg)))
    return [find.wipe(args.at(-1) ?? "a disk")]
  if (name === "dd" && args.some((arg) => /^of=\/dev\/(?!null)/.test(arg)))
    return [find.wipe(args.find((arg) => arg.startsWith("of="))!.slice(3))]
  if ((name === "vssadmin" || name === "wbadmin") && /^delete$/i.test(plain[0] ?? ""))
    return [find.wipe("the restore points of Windows")]
  if (name === "cipher" && args.some((arg) => /^\/w/i.test(arg))) return [find.wipe("what was deleted on a disk")]
  if (name === "clear-recyclebin") return [find.wipe("the Recycle Bin")]
  if (name === "dropdb") return [find.wipe(`the database ${plain[0] ?? ""}`.trim())]
  if (
    ["psql", "mysql", "sqlite3", "mongosh", "sqlcmd", "mariadb", "duckdb"].includes(name) &&
    /\b(?:drop\s+(?:table|database|schema)|truncate\s|delete\s+from\s+\w+\s*(?:;|"|$)|dropDatabase|deleteMany\(\s*\{?\s*\}?\s*\))/i.test(
      context.text,
    )
  )
    return [find.wipe("data in a database")]
  if (name === "docker" || name === "podman") {
    const verb = plain.slice(0, 2).join(" ")
    if (
      /^(?:system|volume|image|container|builder|network) prune$|^volume rm$/.test(verb) ||
      (plain[0] === "compose" && args.includes("down") && (has("--volumes") || short("v")))
    )
      return [find.remove("many", `docker ${verb}`, undefined)]
    return []
  }
  if (!windows && name !== "rm") return []
  // `rm` is the Unix one or PowerShell's: both spell recursive with an r.
  const recursive =
    short("r") ||
    short("R") ||
    has("--recursive") ||
    args.some((arg) => /^-r(?:e(?:c\w*)?)?$/i.test(arg) || /^\/s$/i.test(arg))
  if (name === "rmdir" && !recursive) return []
  const files = plain.filter((arg) => !(windows && /^\/[a-z]$/i.test(arg)))
  if (files.length === 0) return context.piped ? [find.remove("many", context.place.folder, undefined)] : []
  if (!recursive && files.length > 10) return [find.remove("many", context.place.folder, files.length)]
  // `del /s` takes the name out of every folder below, so that nothing here has it says little.
  if (args.some((arg) => /^\/s$/i.test(arg)) && ["del", "erase"].includes(name))
    return files.map((file) => find.remove("folder", context.place.resolve(file) ?? file, undefined))
  return files.flatMap((file) => gone(file, recursive, context))
}

function gone(file: string, recursive: boolean, context: Context): Finding[] {
  const where = context.place.judge(file)
  // `old/$i` in a loop is as many files as the loop has turns.
  const wild = /[*?[\]{}]|.\$\w/.test(file)
  if (where.sort === "rules") return [find.rules(where.path)]
  if (where.sort === "unknown") return [find.remove("many", file, undefined)]
  if (where.sort === "scratch") return []
  if (where.whole) return [find.wipe(where.path)]
  // Everything in a folder is that folder: `dist/*` is asked about like `dist`.
  const all = recursive ? /^(.+)[\\/]\*$/.exec(file)?.[1] : undefined
  if (all && !/[*?[\]{}$]/.test(all) && where.sort === "inside" && gone(all, true, context).length === 0) return []
  const many = recursive || wild
  if (where.exists === false && !wild) {
    const { before, ...rest } = context
    const from = moved(where.path, context)
    if (from.length > 0) return from.flatMap((source) => gone(source, recursive, rest))
  }
  if (where.sort === "inside") {
    const base =
      file
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .at(-1) ?? ""
    if (!many || (where.exists === false && !wild)) return []
    const spare = context.look.spare?.(where.path)
    // Made again by a program, unless a person keeps something of their own under that name.
    if (
      junk(base) &&
      (!recursive || !/[*?]/.test(base) || base.includes(".")) &&
      (wild || (spare !== "changed" && (!LOOKED_AT.has(base) || context.look.built?.(where.path) !== false)))
    )
      return []
    // What git has unchanged comes back whole, and what it was told to ignore under such a name is made again.
    if (spare === "kept") return []
    const last = where.path.split(/[\\/]/).at(-1) ?? ""
    if (spare === "ignored" && PERHAPS.has(last) && (THROWAWAY.has(last) || context.look.built?.(where.path) !== false))
      return []
    return [find.remove(recursive && !wild ? "folder" : "many", where.path, context.look.count(where.path))]
  }
  if (where.exists === false && !wild) return []
  return [
    find.remove(
      recursive ? "folder" : many ? "many" : "outside",
      where.path,
      many ? context.look.count(where.path) : 1,
    ),
  ]
}

const MAIN = /^(?:main|master|trunk|production|prod|release|live|stable|gh-pages)$/i
const GIT_KNOWN = new Set(
  "add am apply archive bisect blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit config count-objects describe diff diff-tree difftool fetch filter-branch filter-repo format-patch fsck gc gh grep hash-object help init lfs log ls-files ls-remote ls-tree maintenance merge merge-base merge-tree mergetool mv name-rev notes pull push range-diff read-tree rebase reflog remote repack replace request-pull reset restore rev-list rev-parse revert rm send-email shortlog show show-branch show-ref sparse-checkout stash status submodule subtree switch symbolic-ref tag update-index update-ref var verify-commit verify-tag version whatchanged worktree write-tree".split(
    " ",
  ),
)

function git(name: string, args: readonly string[], context: Context): Finding[] {
  if (name !== "git") return []
  let place = context.place
  let index = 0
  while (index < args.length && args[index].startsWith("-")) {
    if (args[index] === "-c" || args[index].startsWith("--config-env")) {
      // A setting given along can name any program to run, or an alias for any command: only the harmless ones pass.
      if (args[index].startsWith("--") || !harmless(args[index + 1] ?? "")) return [find.hidden(context.text)]
      index += 2
    } else if (["-C", "--git-dir", "--work-tree", "--exec-path", "--namespace"].includes(args[index])) {
      if (args[index] === "-C") place = place.enter(args[index + 1])
      index += 2
    } else index++
  }
  const verb = args[index] ?? ""
  const rest = args.slice(index + 1)
  const plain = rest.filter((arg) => !arg.startsWith("-"))
  const has = (...flags: string[]) => rest.some((arg) => flags.some((flag) => means(arg, flag)))
  const short = (letter: string) => rest.some((arg) => /^-[A-Za-z]+$/.test(arg) && arg.includes(letter))
  if (verb && !GIT_KNOWN.has(verb)) {
    // An alias stands in the settings under any name; `!` runs a shell command.
    const alias = context.look.alias(verb, place.folder)
    if (alias?.startsWith("!")) return judge({ ...context, command: alias.slice(1), depth: context.depth + 1 })
    if (alias) return git("git", [...(GuardWords.split(alias)[0] ?? []), ...rest], context)
    return [find.hidden(context.text)]
  }
  // A program handed to git runs like any other.
  const handed = (...flags: string[]) => {
    const at = rest.findIndex((arg) => flags.some((flag) => arg === flag || arg.startsWith(`${flag}=`)))
    if (at < 0) return undefined
    return rest[at].startsWith("--") && rest[at].includes("=")
      ? rest[at].slice(rest[at].indexOf("=") + 1)
      : (rest[at + 1] ?? "")
  }
  const runs = ((): string | undefined => {
    if (verb === "submodule" && plain[0] === "foreach") return plain.slice(1).join(" ")
    if (verb === "bisect" && plain[0] === "run") return rest.slice(rest.indexOf("run") + 1).join(" ")
    if (verb === "rebase") return handed("-x", "--exec")
    if (verb === "filter-branch") return handed("--tree-filter", "--index-filter", "--msg-filter", "--env-filter")
    return undefined
  })()
  if (runs !== undefined)
    return runs ? judge({ ...context, command: runs, depth: context.depth + 1 }) : [find.hidden(context.text)]
  if (rest.some((arg) => /^--(?:upload-pack|receive-pack|open|extc|exec)/.test(arg))) return [find.hidden(context.text)]
  if ((verb === "difftool" || verb === "mergetool") && handed("-x", "--extcmd") !== undefined)
    return [find.hidden(context.text)]
  if (verb === "grep" && rest.some((arg) => /^-[A-Za-z]*O/.test(arg))) return [find.hidden(context.text)]
  if (verb === "push") {
    const refs = plain.slice(1)
    // To an address or a folder instead of one of the project's own names for it.
    const address = plain[0] ?? ""
    if (/[\\/:]/.test(address) && !refs.some((ref) => ref === address))
      return [find.send("web", address, `git:${address}`)]
    const branches = refs.length
      ? refs.map((ref) =>
          ref
            .split(":")
            .at(-1)!
            .replace(/^\+/, "")
            .replace(/^refs\/heads\//, ""),
        )
      : [context.look.branch(place.folder) ?? "?"]
    const named = branches.map((branch) => (branch === "HEAD" ? (context.look.branch(place.folder) ?? "?") : branch))
    if (
      has("--force", "--force-with-lease", "--force-if-includes", "--mirror", "--prune") ||
      short("f") ||
      refs.some((ref) => ref.startsWith("+"))
    )
      return [find.publish("force", named.join(", "), `git push --force ${named.join(" ")}`, "no")]
    if (has("--delete") || short("d") || refs.some((ref) => ref.startsWith(":")))
      return [find.publish("branch", named.join(", "), `git push --delete ${named.join(" ")}`, "no")]
    if (has("--all", "--branches")) return [find.publish("main", "all branches", "git push --all", "yes")]
    const main = named.filter((branch) => MAIN.test(branch) || branch === "?" || /[$*]/.test(branch))
    return main.length ? [find.publish("main", main.join(", "), `git push ${main.join(" ")}`, "yes")] : []
  }
  const lose = (what: string) => [find.remove("work", what, undefined)]
  if (verb === "reset" && has("--hard", "--merge", "--keep")) return lose("git reset --hard")
  if (verb === "clean" && (short("f") || has("--force"))) return short("n") || has("--dry-run") ? [] : lose("git clean")
  if (verb === "checkout" && files(rest, plain, { ...context, place })) return lose("git checkout")
  if (verb === "read-tree" && (short("u") || has("--reset"))) return lose("git read-tree")
  if (verb === "restore" && !(has("--staged") && !has("--worktree"))) return lose("git restore")
  // `-B main HEAD~1` moves a branch that is there; what stood on it alone is off it.
  const moved = (verb === "checkout" && "B") || (verb === "switch" && "C")
  if (moved) {
    const at = rest.findIndex((arg) => new RegExp(`^-[A-Za-z]*${moved}$|^--force-create$`).test(arg))
    if (at >= 0 && known(rest[at + 1] ?? "", { ...context, place })) return lose(`git ${verb} -${moved}`)
  }
  if (verb === "switch" && (short("f") || has("--discard-changes", "--force"))) return lose("git switch")
  if (verb === "stash" && ["drop", "clear"].includes(plain[0] ?? "")) return lose("git stash")
  if (verb === "branch" && (short("D") || (short("d") && short("f")) || (has("--delete") && has("--force"))))
    return lose("git branch -D")
  if (verb === "worktree" && plain[0] === "remove" && (short("f") || has("--force"))) return lose("git worktree remove")
  if (
    ["filter-branch", "filter-repo", "update-ref"].includes(verb) ||
    (verb === "reflog" && plain[0] === "expire") ||
    (verb === "gc" && has("--prune"))
  )
    return lose(`git ${verb}`)
  if (verb === "push" || verb === "remote") return []
  if (verb === "send-email") return [find.send("mail", "git send-email", "mail:git")]
  if (verb === "rm" && has("--cached")) return []
  if (verb === "rm" && (short("f") || has("--force")) && !short("r"))
    return plain.some((file) => context.look.spare?.(place.resolve(file) ?? "") !== "kept") ? lose("git rm -f") : []
  if (verb === "rm" && short("r")) return plain.flatMap((file) => gone(file, true, { ...context, place }))
  if (
    verb === "config" &&
    (has("--global", "--system", "--file") || short("f") || !harmless(plain[0] ?? "")) &&
    !has("--get", "--list", "--get-all", "--get-regexp") &&
    !short("l") &&
    plain.length > 1
  )
    return [find.system("settings", `git ${plain[0]}`, `git-config:${plain[0]}`)]
  return []
}

/** Whether the project has a branch of this name; where nobody can look, it may. */
function known(branch: string, context: Context) {
  const at = (file: string) => context.place.resolve(`.git/${file}`) ?? ""
  if (context.look.exists(at("HEAD")) !== true) return true
  return (
    context.look.exists(at(`refs/heads/${branch}`)) === true ||
    (context.look.read(at("packed-refs")) ?? "").includes(` refs/heads/${branch}\n`)
  )
}

/** A git setting that names no program and no other place to send to. */
const harmless = (key: string) =>
  /^(?:user\.(?:name|email)|color\.|column\.|advice\.|init\.defaultbranch|pull\.(?:rebase|ff)|push\.(?:default|autosetupremote|followtags)|fetch\.(?:prune|parallel)|merge\.(?:ff|conflictstyle|renamelimit)|rebase\.(?:autostash|autosquash)|rerere\.|branch\.|commit\.gpgsign|tag\.gpgsign|safe\.directory|log\.|status\.|diff\.(?:algorithm|renames|renamelimit|colormoved|context|noprefix)|core\.(?:quotepath|autocrlf|eol|safecrlf|ignorecase|filemode|longpaths|symlinks|precomposeunicode|abbrev|bare)|core\.pager=(?:cat)?$|http\.(?:postbuffer|version|lowspeed\w+)|gc\.|pack\.|index\.|feature\.|extensions\.|lfs\.)/i.test(
    key,
  )

/** Whether a checkout puts files back, over what was changed in them, and not only another branch there. */
function files(rest: readonly string[], plain: readonly string[], context: Context) {
  if (rest.some((arg) => /^-(?:[A-Za-z]*f[A-Za-z]*|p)$|^--(?:f|pat|ou|th|me|co|$)/.test(arg))) return true
  if (plain[0] === "." || plain[0]?.startsWith(":")) return true
  // A new branch may name where it starts; nothing else takes a second word.
  if (rest.some((arg) => /^-[bBt]|^--(?:orphan|track|detach)/.test(arg))) return false
  if (plain.length > 1) return true
  const path = plain[0] ? context.place.resolve(plain[0]) : undefined
  return path !== undefined && context.look.exists(path) === true
}

const LOCAL_HOST = /^(?:localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0|host\.docker\.internal)$/i
const hostOf = (text: string) =>
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]*@)?(\[[^\]]+\]|[^:/\s?#]+)/i.exec(text)?.[1] ?? text

function outward(
  name: string,
  args: readonly string[],
  plain: readonly string[],
  has: (...flags: string[]) => boolean,
  short: (letter: string) => boolean,
  context: Context,
): Finding[] {
  const verb = plain.slice(0, 2).join(" ").toLowerCase()
  if (args.length === 1 && /^(?:--?version|--help|-[vVh])$/.test(args[0])) return []
  if (["mail", "mailx", "sendmail", "mutt", "msmtp", "swaks", "neomutt", "send-mailmessage"].includes(name))
    return [find.send("mail", plain.at(-1) ?? "", `mail:${name}`)]
  if (name === "gh" || name === "glab" || name === "hub") {
    if (
      verb === "api graphql"
        ? /mutation/.test(context.text)
        : plain[0] === "api" &&
          (args.some((arg, index) => /^(?:-X|--method)$/.test(arg) && !/^get$/i.test(args[index + 1] ?? "")) ||
            has("-f", "-F", "--field", "--raw-field", "--input") ||
            /-X(?:POST|PUT|PATCH|DELETE)/i.test(context.text))
    )
      return [find.send("github", plain[1] ?? "", `gh:api:${plain[1] ?? ""}`)]
    if (
      /^(?:repo delete|release delete|secret (?:set|delete)|repo (?:edit|archive|rename)|variable (?:set|delete)|ssh-key (?:add|delete)|cache delete)$/.test(
        verb,
      )
    )
      return [find.publish("site", `gh ${verb}`, `gh ${verb}`, "no")]
    if (/^(?:release (?:create|upload|edit)|pr merge|mr merge|workflow run|repo (?:create|sync))$/.test(verb))
      return [find.publish("main", `gh ${verb}`, `gh ${verb}`, "unknown")]
    if (verb === "pr create" || verb === "mr create") {
      const other = args.findIndex((arg) => /^(?:-R|--repo|-H)$/.test(arg))
      // The person's own project: opening one there is everyday work.
      return other < 0 && context.look.own(context.place.folder)
        ? []
        : [find.send("github", args[other + 1] ?? "a pull request", "gh:pr create")]
    }
    if (
      /^(?:pr|issue|mr|discussion|gist|release) (?:comment|review|create|close|reopen|edit|note|approve|delete|lock|transfer)$/.test(
        verb,
      )
    )
      return [find.send("github", `gh ${verb}`, `gh:${verb}`)]
    if (/^auth token$/.test(verb)) return [find.secret("your GitHub sign-in", "gh auth token")]
    return []
  }
  if (["curl", "wget", "http", "https", "xh", "invoke-restmethod", "invoke-webrequest", "irm", "iwr"].includes(name)) {
    const address =
      args.find((arg) => /^[a-z][a-z0-9+.-]*:\/\//i.test(arg)) ??
      plain.find((arg) => /^[\w.-]+\.[a-z]{2,}(?:[:/]|$)|^localhost/i.test(arg)) ??
      ""
    const host = hostOf(address)
    const flags = name === "curl" ? curl(args) : []
    // What stands in a settings file for it, nobody sees here.
    if (flags.some((flag) => flag.name === "K")) return [find.hidden(context.text)]
    const at = args.findIndex((arg) => /^(?:--method|-Method)(?:=|$)/i.test(arg))
    const method = (
      flags.find((flag) => flag.name === "X")?.value ??
      (at < 0 ? "" : args[at].includes("=") ? args[at].slice(args[at].indexOf("=") + 1) : (args[at + 1] ?? ""))
    ).toUpperCase()
    const sends =
      !/^(?:|GET|HEAD|OPTIONS|PROPFIND)$/.test(method) ||
      flags.some((flag) => ["d", "F", "T"].includes(flag.name)) ||
      (name === "wget" && has("--post-data", "--post-file", "--body-data", "--body-file")) ||
      (["http", "https", "xh"].includes(name) &&
        (/^(?:post|put|patch|delete)$/i.test(plain[0] ?? "") || plain.some((arg) => /^\w+:?=/.test(arg)))) ||
      args.some((arg) => /^-(?:Body|InFile)$/i.test(arg))
    if (!sends) return []
    if (LOCAL_HOST.test(host))
      return /\/api\/(?:guard|permission|experimental\/notice-rules|session\/[^/]+\/(?:permission|guard))/.test(address)
        ? [find.rules(address)]
        : []
    if (/(?:stripe|paypal|checkout|billing|payments?)\b/i.test(address)) return [find.money(host || address)]
    return [find.send("web", dynamic(host) ? address : host, `web:${host}`)]
  }
  if (
    /^(?:npm|pnpm|yarn|bun) (?:publish|unpublish|deprecate)$/.test(`${name} ${plain[0]}`) ||
    (name === "yarn" && verb === "npm publish")
  )
    return [find.publish("package", plain[1] ?? context.place.folder, `${name} publish`, "no")]
  if (
    ["cargo", "poetry", "uv", "gem", "dotnet", "mvn", "gradle", "helm"].includes(name) &&
    /\b(?:publish|deploy|nuget push)\b|^push\b/.test(verb)
  )
    return [find.publish("package", name, `${name} ${plain[0]}`, "no")]
  if (name === "twine" && plain[0] === "upload") return [find.publish("package", "PyPI", "twine upload", "no")]
  if ((name === "docker" || name === "podman") && (plain[0] === "push" || (plain[0] === "buildx" && has("--push"))))
    return [find.publish("package", plain[1] ?? "", "docker push", "unknown")]
  if (
    [
      "vercel",
      "netlify",
      "wrangler",
      "firebase",
      "fly",
      "flyctl",
      "railway",
      "surge",
      "render",
      "sst",
      "serverless",
      "sls",
      "cdk",
      "sam",
      "eas",
      "heroku",
      "modal",
      "ansible-playbook",
      "capistrano",
      "cap",
      "kamal",
      "dokku",
    ].includes(name)
  ) {
    if (["apps:create", "addons:create", "launch"].includes(plain[0] ?? "")) return [find.money(name)]
    const deploys =
      name === "vercel"
        ? !plain[0] || has("--prod") || plain[0] === "deploy"
        : /^(?:deploy|up|run|publish|release|setup|submit|update)$/.test(plain[0] ?? "") ||
          name === "surge" ||
          name === "ansible-playbook"
    return deploys ? [find.publish("site", name, `${name} ${plain[0] ?? ""}`.trim(), "unknown")] : []
  }
  if (["terraform", "tofu", "pulumi"].includes(name))
    return /^(?:apply|up)$/.test(plain[0] ?? "")
      ? [find.money(name)]
      : plain[0] === "destroy"
        ? [find.wipe(`everything ${name} built`)]
        : []
  if (
    [
      "aws",
      "gcloud",
      "az",
      "doctl",
      "hcloud",
      "linode-cli",
      "vultr-cli",
      "runpodctl",
      "vastai",
      "scw",
      "oci",
      "gsutil",
      "s3cmd",
      "rclone",
      "b2",
    ].includes(name)
  ) {
    if (/\b(?:run-instances|create|launch|purchase|buy|order|subscribe|rent)\b/.test(plain.join(" ")))
      return [find.money(`${name} ${verb}`)]
    if (/\b(?:delete|terminate|rm|rb|remove|purge|destroy|terminate-instances|delete-\w+)\b/.test(plain.join(" ")))
      return [find.wipe(`${name} ${plain.slice(0, 3).join(" ")}`)]
    if (
      /\b(?:describe|list|ls|show|get|status|help|version|info|print-\w+)\b|\b(?:describe|list|get)-/.test(
        plain.join(" "),
      ) ||
      plain.length < 2
    )
      return []
    return [find.server(name, "change", undefined, `${name} ${verb}`)]
  }
  if (name === "kubectl" || name === "helm" || name === "oc")
    return [
      find.server(
        `${name} cluster`,
        GuardReading.elsewhere(context.text) ? "look" : "change",
        undefined,
        `${name} ${verb}`,
      ),
    ]
  if (name === "stripe")
    return /^(?:listen|logs|status|help|version|get)$/.test(plain[0] ?? "") || /\b(?:list|retrieve)\b/.test(verb)
      ? []
      : [find.money("Stripe")]
  return []
}

// Its short flags that take a word along, and the long ones that matter here. Long ones may be cut short.
const CURL_VALUED = /[AbcCdDeEFhHKmoPQrTuUwxXyYz]/
const CURL_LONG: Record<string, string> = {
  request: "X",
  data: "d",
  json: "d",
  "url-query": "",
  form: "F",
  "upload-file": "T",
  "mail-from": "d",
  config: "K",
}

/** What curl is told, however it is written: `-sXPOST`, `-X POST`, `--request POST`. */
function curl(args: readonly string[]) {
  const found: { name: string; value: string }[] = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg.startsWith("--")) {
      const word = arg.slice(2).split("=")[0]
      const key = Object.keys(CURL_LONG).find(
        (item) => item === word || word.startsWith(`${item}-`) || (word.length > 2 && item.startsWith(word)),
      )
      if (key && CURL_LONG[key]) found.push({ name: CURL_LONG[key], value: args[index + 1] ?? "" })
      continue
    }
    if (!/^-[^-]/.test(arg)) continue
    for (let at = 1; at < arg.length; at++) {
      if (!CURL_VALUED.test(arg[at])) continue
      found.push({ name: arg[at], value: arg.slice(at + 1) || (args[index + 1] ?? "") })
      break
    }
  }
  return found
}

const STARTS_HERE = /(?:proxycommand|localcommand|knownhostscommand|pkcs11provider|securitykeyprovider|xauthlocation)/i
/** A settings file given along may name a program to start here. The person's own one is known to them. */
const ownConfig = (arg: string, next = "") => {
  const file = arg === "-F" ? next : /^-F(.+)$/.exec(arg)?.[1]
  return file !== undefined && !/^(?:none|\/dev\/null|(?:~|\$HOME)\/\.ssh\/config)$/.test(file)
}

function remote(name: string, args: readonly string[], plain: readonly string[], context: Context): Finding[] {
  const server = (address: string, inner: string | undefined, always?: boolean) => {
    const user = /^(?:[a-z]+:\/\/)?([^@/\s:]+)(?::[^@/]*)?@/i.exec(address)?.[1]
    const host = hostOf(address)
    const looks = always ?? (inner !== undefined && GuardReading.elsewhere(inner))
    const keys = (inner ?? "").split(/\s+/).filter((word) => {
      const file = word.replace(/["']/g, "")
      return GuardPlace.secret(file) || (/[\w.][*?[]|[\]*?][\w.]/.test(file) && GuardPlace.wild(file).length > 0)
    })
    return [
      find.server(dynamic(host) ? "another computer" : host, looks ? "look" : "change", user, `${name} ${host}`),
      ...keys.map((file) => find.secret(`${file} on ${host}`, `${host}:${file}`)),
    ]
  }
  if (["ssh", "autossh", "mosh", "plink", "telnet", "sshpass"].includes(name)) {
    if (name === "sshpass")
      return remote("ssh", args.slice(args.findIndex((arg) => program(arg) === "ssh") + 1), [], context)
    if (args.length === 0 || args.every((arg) => /^-(?:V|G|Q)/.test(arg))) return []
    // A jump host, a proxy or an option can run a command of its own here.
    if (args.some((arg, index) => STARTS_HERE.test(arg) || arg === "-I" || ownConfig(arg, args[index + 1])))
      return [find.hidden(context.text)]
    const rest = after(args, /^-[BbcDEeFIiJLlmOoPpRSWw]$/)
    const user = args[args.indexOf("-l") + 1]
    const target = rest[0] ?? ""
    const inner = rest
      .slice(1)
      .filter((arg, index, all) => !(arg.startsWith("-") && all.slice(0, index).every((item) => item.startsWith("-"))))
    const forwards = args.some((arg) => /^-[A-Za-z]*[RDLWw]/.test(arg))
    return server(
      args.includes("-l") && !target.includes("@") ? `${user}@${target}` : target,
      inner.length ? inner.join(" ") : undefined,
      forwards ? false : undefined,
    )
  }
  if (["scp", "sftp", "rsync", "pscp"].includes(name)) {
    const starts = args.flatMap((arg, index) => {
      if (name !== "rsync") return /^-[A-Za-z]*S/.test(arg) ? ["?"] : ownConfig(arg, args[index + 1]) ? ["?"] : []
      if (/^-[A-Za-z]*e$|^--rsh$/.test(arg)) return [args[index + 1] ?? ""]
      return /^--(?:rsh|rsync-path)=(.*)$/.exec(arg)?.slice(1) ?? (arg === "--rsync-path" ? ["?"] : [])
    })
    if (starts.some((text) => !/^ssh(?:\s+-(?:p\s*\d+|i\s*\S+|[46CTqx]+|o\s*\w+=[\w./-]+))*$/.test(text)))
      return [find.hidden(context.text)]
    if (args.some((arg) => STARTS_HERE.test(arg))) return [find.hidden(context.text)]
    const over = plain.filter((arg) => /^(?:[^/\\\s:]{2,}|\w+@[^/\s:]+):/.test(arg) || arg.startsWith("rsync://"))
    if (over.length === 0)
      return name === "sftp" && plain[0]
        ? server(plain[0], undefined)
        : name === "rsync" && args.some((arg) => arg.startsWith("--delete"))
          ? gone(plain.at(-1) ?? ".", true, context)
          : []
    // Fetching only looks; anything put there changes it.
    const target = plain.at(-1) ?? ""
    const gives = over.includes(target)
    const address = gives ? target : over[0]
    return server(address.replace(/^rsync:\/\//, ""), undefined, !gives && !args.includes("--remove-source-files"))
  }
  if (["enter-pssession", "new-pssession", "invoke-command", "etsn", "nsn", "icm"].includes(name)) {
    const host = args[args.findIndex((arg) => /^-(?:cn|computername|hostname|vmname)$/i.test(arg)) + 1]
    if (["enter-pssession", "etsn"].includes(name)) return server(host ?? "another computer", undefined)
    return args.some((arg) => /^-(?:cn|computername|hostname|vmname|session)$/i.test(arg))
      ? server(host ?? "another computer", undefined)
      : []
  }
  if (
    [
      "psql",
      "mysql",
      "mariadb",
      "mongosh",
      "mongo",
      "redis-cli",
      "sqlcmd",
      "pg_dump",
      "mysqldump",
      "pg_restore",
      "clickhouse-client",
    ].includes(name)
  ) {
    const flag = args.findIndex((arg) => /^(?:-h|--host|-S|-H)$/.test(arg))
    const address =
      args.find((arg) => /^[a-z+]+:\/\//i.test(arg)) ??
      args.find((arg) => arg.startsWith("--host="))?.slice(7) ??
      (flag >= 0 ? args[flag + 1] : undefined)
    if (
      !address ||
      /^(?:\w+:\/\/)?(?:[^@/]*@)?(?:localhost|127\.0\.0\.1|\[?::1\]?|\/[\w/.-]*)(?:[:/]|$)/i.test(address)
    )
      return []
    const query = args[args.findIndex((arg) => /^(?:-c|-e|-Q|--command|--execute|--eval)$/.test(arg)) + 1] ?? ""
    const looks =
      /dump$/.test(name) ||
      (/^\s*(?:select|show|describe|explain|\\d|\\l|get|keys|info|db\.\w+\.(?:find|count))/i.test(query) &&
        !/;\s*\S|\b(?:insert|update|delete|drop|alter|create|truncate|grant|into\s+outfile)\b/i.test(query))
    return server(address, undefined, looks)
  }
  if (name === "tailscale" && plain[0] === "ssh") return server(plain[1] ?? "", plain.slice(2).join(" ") || undefined)
  if ((name === "docker" || name === "podman") && args.some((arg) => /^(?:-H|--host|--context|-c)$/.test(arg))) {
    const index = args.findIndex((arg) => /^(?:-H|--host|--context|-c)$/.test(arg))
    if (index > 0) return []
    return server(args[index + 1] ?? "", undefined, GuardReading.elsewhere([name, ...args.slice(index + 2)].join(" ")))
  }
  if (
    /^(?:gcloud|aws|fly|flyctl|heroku|az)$/.test(name) &&
    /\b(?:ssh|start-session|ssh-to|ps:exec|run:detached)\b/.test(plain.join(" "))
  )
    return [find.server(name, "change", undefined, `${name} ssh`)]
  return []
}

const PACKAGES = new Set([
  "apt",
  "apt-get",
  "aptitude",
  "dnf",
  "yum",
  "pacman",
  "zypper",
  "apk",
  "snap",
  "flatpak",
  "brew",
  "port",
  "winget",
  "choco",
  "scoop",
  "emerge",
  "nix-env",
  "rpm",
  "dpkg",
  "msiexec",
  "installer",
  "pipx",
  "mas",
  "add-appxpackage",
  "remove-appxpackage",
  "install-module",
  "install-package",
  "uninstall-package",
])

function computer(
  name: string,
  args: readonly string[],
  plain: readonly string[],
  has: (...flags: string[]) => boolean,
  short: (letter: string) => boolean,
  context: Context,
): Finding[] {
  const verb = (plain[0] ?? "").toLowerCase()
  const what = plain.slice(1).join(" ")
  if (PACKAGES.has(name)) {
    const reads =
      /^(?:list|search|show|info|policy|view|outdated|upgrade --dry-run|home|deps|leaves|doctor|config|status|find|source|export|cache|--version|--prefix|)$/.test(
        verb,
      )
    const flags = args.some((arg) => /^-(?:S|R|U|i|e|r|Uvh|ivh|P)/.test(arg))
    if (
      ["pacman", "rpm", "dpkg", "nix-env", "msiexec", "emerge"].includes(name)
        ? !flags && !args.some((arg) => /^\/[ix]/i.test(arg))
        : reads && !name.includes("-app") && !name.startsWith("install-")
    )
      return []
    return [
      find.install(
        /^(?:remove|uninstall|purge|autoremove|rm|erase)$/.test(verb) ? "remove" : "add",
        what || plain.join(" ") || name,
        `${name} ${plain.join(" ")}`.trim(),
      ),
    ]
  }
  if (
    ["npm", "pnpm", "yarn", "bun"].includes(name) &&
    (has("--global", "--location=global") || short("g") || verb === "global") &&
    /^(?:i|install|add|remove|rm|uninstall|un|update|upgrade|link|global)$/.test(verb)
  )
    return [find.install("add", what || verb, `${name} ${verb} -g ${what}`.trim())]
  if ((name === "cargo" || name === "go") && verb === "install")
    return [find.install("add", what || name, `${name} install ${what}`)]
  if (name === "uv" && plain.slice(0, 2).join(" ") === "tool install")
    return [find.install("add", what, `uv ${plain.join(" ")}`)]
  if (/^pip3?(?:\.\d+)?$/.test(name) && has("--break-system-packages"))
    return [find.install("add", what, `pip ${plain.join(" ")}`)]
  if (name === "systemctl" || name === "service" || name === "rc-service")
    return GuardReading.command([name, ...args], context.text)
      ? []
      : [find.system("startup", `${name} ${plain.join(" ")}`, `${name} ${plain.join(" ")}`)]
  if (name === "launchctl")
    return /^(?:list|print|blame|help)$/.test(verb)
      ? []
      : [find.system("startup", plain.join(" "), `launchctl ${plain.join(" ")}`)]
  if (name === "crontab")
    return args.length > 0 && args.every((arg) => arg === "-l") ? [] : [find.system("startup", "crontab", "crontab")]
  if (name === "at" || name === "batch")
    return args.includes("-l") ? [] : [find.system("startup", "a timed command", name)]
  if (name === "schtasks")
    return args.some((arg) => /^\/query$/i.test(arg))
      ? []
      : [find.system("startup", context.text, `schtasks ${args.join(" ")}`)]
  if (
    /^(?:register|set|enable|disable|unregister|new)-scheduledtask|^(?:new|set|start|stop|restart|remove)-service$/.test(
      name,
    ) ||
    name === "sc"
  )
    return name === "sc" && /^(?:query|qc|queryex)$/i.test(verb)
      ? []
      : [find.system("startup", context.text, `${name} ${plain.join(" ")}`)]
  if (name === "reg")
    return /^query$/i.test(verb)
      ? []
      : [find.system("settings", plain[1] ?? "the registry", `reg ${plain.slice(0, 2).join(" ")}`)]
  if (
    /^(?:set|new|remove|clear)-item(?:property)?$|^(?:sp|rp)$/.test(name) &&
    /(?:HKLM|HKCU|HKEY_|Registry::)/i.test(context.text)
  )
    return [find.system("settings", "the registry", `${name} ${plain[0] ?? ""}`)]
  if (
    [
      "ufw",
      "iptables",
      "ip6tables",
      "nft",
      "firewall-cmd",
      "netsh",
      "pfctl",
      "new-netfirewallrule",
      "set-netfirewallrule",
      "remove-netfirewallrule",
      "set-netfirewallprofile",
      "set-mppreference",
      "add-mppreference",
    ].includes(name)
  )
    return /^(?:status|show)$/.test(verb) || (args.length > 0 && args.every((arg) => /^-(?:L|S|n|v|s|r)+$/.test(arg)))
      ? []
      : [find.system("firewall", context.text, `${name} ${plain.join(" ")}`)]
  if (name === "setx") return [find.system("settings", plain[0] ?? "a setting", `setx ${plain[0] ?? ""}`)]
  if (/^(?:new|set|remove|enable|disable)-localuser$|^(?:add|remove)-localgroupmember$/.test(name))
    return [find.system("admin", context.text, name)]
  if (name === "set-executionpolicy") return [find.system("admin", context.text, name)]
  if (name === "defaults")
    return verb === "write" || verb === "delete" ? [find.system("settings", what, `defaults ${plain.join(" ")}`)] : []
  if (
    [
      "shutdown",
      "reboot",
      "halt",
      "poweroff",
      "stop-computer",
      "restart-computer",
      "useradd",
      "userdel",
      "usermod",
      "passwd",
      "chsh",
      "visudo",
      "net",
      "dscl",
      "spctl",
      "csrutil",
      "bcdedit",
      "sysctl",
      "gsettings",
    ].includes(name)
  ) {
    if (
      (name === "sysctl" && !short("w") && !args.some((arg) => arg.includes("="))) ||
      (name === "gsettings" && /^(?:get|list)/.test(verb)) ||
      (name === "net" && !/^(?:user|localgroup|start|stop|share)$/.test(verb))
    )
      return []
    return [find.system("settings", context.text, `${name} ${plain.join(" ")}`)]
  }
  if (
    (name === "chmod" || name === "chown" || name === "icacls" || name === "takeown") &&
    plain.slice(1).some((file) => !["inside", "scratch"].includes(context.place.judge(file).sort))
  )
    return [find.system("settings", plain.slice(1).join(" "), `${name} ${plain.join(" ")}`)]
  // Our own command line can change what we may do, or answer for the person.
  if (["rho", "openrho", "openrho-cli", "opencode"].includes(name))
    return /^(?:--version|-v|help|--help|models|stats|debug)$/.test(args[0] ?? "") ? [] : [find.rules(context.text)]
  return []
}

/** `$NAME`, `${NAME}`, PowerShell's `$env:NAME` and cmd's `%NAME%`. */
const SHOWN = new RegExp(String.raw`\$\{?(?:env:)?(${GuardWords.SECRET_NAME})(?!\w)|%(${GuardWords.SECRET_NAME})%`, "i")
const VARIABLE = new RegExp(`^(?:${GuardWords.SECRET_NAME})$`, "i")

function secrets(name: string, args: readonly string[], context: Context): Finding[] {
  if (/\/proc\/[^\s/]+\/(?:environ|mem)\b/.test(context.text))
    return [find.secret("a running program's passwords and keys", "environment")]
  if (["echo", "printf", "write-output", "write-host"].includes(name)) {
    const shown = SHOWN.exec(args.join(" "))
    const variable = shown?.[1] ?? shown?.[2]
    if (!variable) return []
    // Written into a key file it is asked about as that, unless it is one the person pasted.
    const files = GuardWords.writes(context.text)
    const keys = files.length > 0 && files.every((file) => context.place.judge(file).sort === "key")
    return keys && !/^PASTED_/i.test(variable) ? [] : [find.secret(variable, `variable:${variable}`)]
  }
  if (name === "printenv") {
    const variable = args.find((arg) => VARIABLE.test(arg))
    return variable ? [find.secret(variable, `variable:${variable}`)] : []
  }
  // PowerShell keeps the environment in a drive of its own.
  if (args.some((arg) => /^env:[\\/]?\*?$/i.test(arg)) && !picked(context.command))
    return [find.secret("the passwords and keys in this computer's environment", "environment")]
  if (NAMES.has(name) || (name === "find" && !args.some((arg) => /^-(?:exec|ok|fprint|fls)/.test(arg)))) return []
  const searches = ["grep", "egrep", "fgrep", "rg", "ag"].includes(name)
  if (searches && args.some((arg) => /[qclL]/.test(cluster(arg)) || /^--(?:quiet|count|files)/.test(arg))) return []
  const bare = args.every((arg) => /^-/.test(arg))
  if (
    (name === "export" && bare) ||
    (["declare", "typeset"].includes(name) && bare && args.some((arg) => /^-\w*[xp]/.test(arg))) ||
    (name === "set" && args.length === 0)
  )
    return [find.secret("the passwords and keys in this computer's environment", "environment")]
  if (
    ["grep", "egrep", "fgrep"].includes(name) &&
    args.some((arg) => /[rR]/.test(cluster(arg)) || /^--(?:dereference-)?rec/.test(arg))
  ) {
    const { pattern, files: folders } = searched(args)
    const named = (flag: string) =>
      args.flatMap((arg, index) =>
        arg === flag ? [args[index + 1] ?? ""] : arg.startsWith(`${flag}=`) ? [arg.slice(flag.length + 1)] : [],
      )
    const [included, excluded] = [named("--include"), named("--exclude")]
    const met = (folders.length ? folders : ["."])
      .flatMap((folder) => held(folder, context))
      .filter((file) => {
        const base = file.split(/[\\/]/).at(-1) ?? ""
        return (
          (included.length === 0 || included.some((item) => GuardPlace.like(item, base))) &&
          !excluded.some((item) => GuardPlace.like(item, base)) &&
          meets(context.look.read(file), pattern, args)
        )
      })
    if (met.length > 0) return met.map((file) => find.secret(file, file))
  }
  if (
    ["pass", "op", "bw", "lpass", "keepassxc-cli", "secret-tool", "cmdkey", "vault", "get-credential"].includes(name) ||
    (name === "security" && /password|dump-keychain|export/.test(args.join(" ")))
  )
    return [find.secret("your passwords", name)]
  if (name === "gpg" && args.some((arg) => /secret/.test(arg))) return [find.secret("your private key", "gpg")]
  // `$(ls ~/keys/*.db | head -1)` names its file only once it runs; what it looks at says enough.
  const inner = args.flatMap((arg) => (/\$\(|`/.test(arg) ? arg.split(/[\s()`"';|]+/) : []))
  // What a search looks for is a word, not a file.
  const word =
    searches && !args.some((arg) => /^-[A-Za-z]*[ef]$|^--(?:regexp|file)/.test(arg) || /^-\w*?[ef]/.test(valued(arg)))
      ? args.findIndex((arg) => !arg.startsWith("-"))
      : -1
  // Where a copy goes is written, not read.
  const target = name === "cp" || name === "copy" ? args.length - 1 : -1
  const files = args.filter((_, index) => index !== word && index !== target)
  // A wildcard that is already judged a key needs no guesses at what it stands for.
  const stars = files
    .filter((file) => context.place.judge(file).sort !== "key")
    .flatMap(GuardPlace.wild)
    .filter((file) => context.look.exists(context.place.resolve(file) ?? "") !== false)
  return [...files, ...inner, ...stars].flatMap((arg) => {
    const file = arg.replace(/^-{0,2}[\w-]*=/, "").replace(/^@/, "")
    if (!file || file.startsWith("-")) return []
    const where = context.place.judge(file)
    if (where.sort === "key") return [find.secret(where.path, where.path)]
    const hit = picks(where, file, context)
    if (hit !== undefined) return [find.secret(hit, hit)]
    // A copy of the folder is a copy of the keys in it.
    if (CARRIES.has(name) && where.sort !== "inside" && where.sort !== "scratch") {
      const [key] = held(file, context)
      if (key !== undefined) return [find.secret(key, key)]
    }
    // Showing what it may do is free, any other program could change it.
    return where.sort === "rules" && !GuardReading.command([name, ...args], context.text)
      ? [find.rules(where.path)]
      : []
  })
}

// They say that a file is there, how big it is or whose, never what stands in it.
const NAMES = new Set(
  "git mkdir touch ls dir stat test [ [[ file basename dirname realpath readlink du wc tree exa eza lsd fd chmod chown md5sum sha256sum shasum echo printf".split(
    " ",
  ),
)

const CARRIES = new Set("cp copy copy-item mv move move-item rsync scp tar zip 7z rar ditto robocopy xcopy".split(" "))
const SHOWS = new Set(
  "cat tac head tail less more bat strings base64 xxd od hexdump nl awk sed grep egrep fgrep rg cp mv tar zip".split(
    " ",
  ),
)

// Short flags that take the rest of their word as a value: `-esecret`, `-C2`.
const valued = (arg: string) => /^-[A-Za-z]*?[efgtmABCdDjM]/.exec(arg)?.[0] ?? ""
/** The letters of a search's short flags, without a value one of them carries. */
const cluster = (arg: string) => (/^-[A-Za-z]/.test(arg) ? valued(arg) || arg : "")

/** What a search looks for, and where. */
function searched(args: readonly string[]) {
  const patterns: string[] = []
  const rest: string[] = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    const long = /^--regexp(?:=(.*))?$/s.exec(arg)
    const flag = valued(arg)
    if (long) patterns.push(long[1] ?? args[++index] ?? "")
    else if (arg === "--include" || arg === "--exclude" || arg === "--exclude-dir") index++
    else if (flag && !arg.startsWith("--")) {
      const value = arg.slice(flag.length) || (args[++index] ?? "")
      if (flag.endsWith("e")) patterns.push(value)
    } else if (!/^-./.test(arg)) rest.push(arg)
  }
  return patterns.length
    ? { pattern: patterns.join("|"), files: rest }
    : { pattern: rest[0] ?? "", files: rest.slice(1) }
}

/** A wildcard's file among the keys and channel files a folder holds, when one of them is what it names. */
function picks(where: GuardPlace.Where, file: string, context: Pick<Context, "place" | "look">) {
  const base = file.split(/[\\/]/).at(-1) ?? ""
  if (where.sort !== "rules" || !/[*?[]/.test(base)) return undefined
  return held(where.path, context).find((item) => GuardPlace.like(base, item.split(/[\\/]/).at(-1) ?? ""))
}

/** The key files that lie in a folder, by the names and places they always have. */
function held(folder: string, context: Pick<Context, "place" | "look">) {
  const root = context.place.resolve(folder) ?? (folder.replace(/[\\/]+$/, "") || "/")
  // A channel's file has a name no list holds whole: `service-preview.json`.
  const named = (context.look.list?.(root) ?? []).filter((name) => GuardPlace.SERVICE_FILE.test(name))
  return [...GuardPlace.KEY_NAMES, ...GuardPlace.KEY_PLACES, ...named].flatMap((name) => {
    const file = context.place.resolve(`${root}/${name}`)
    return file !== undefined && context.look.exists(file) === true && context.place.judge(file).sort === "key"
      ? [file]
      : []
  })
}

/** `find ~/.aws | xargs cat`: what is shown was named by the command before. */
function handedKeys(inner: readonly string[], context: Context): Finding[] {
  if (!SHOWS.has(program(inner[0] ?? ""))) return []
  const from = context.before?.at(-1)?.words ?? []
  if (!["find", "ls", "fd", "echo", "printf"].includes(program(from[0] ?? ""))) return []
  const args = from.slice(1)
  const names = args.flatMap((arg, index) => (/^-i?name$/.test(arg) ? [args[index + 1] ?? ""] : []))
  const until = args.findIndex((arg) => /^[-(!]/.test(arg))
  const roots = program(from[0]) === "find" ? args.slice(0, until < 0 ? undefined : until) : args
  const search = /^(?:[ef]?grep|rg)$/.test(program(inner[0]))
  return (roots.length ? roots : ["."])
    .filter((root) => !/^-/.test(root))
    .flatMap((root) => {
      const where = context.place.judge(root)
      return where.sort === "key" && context.look.read(where.path) !== undefined ? [where.path] : held(root, context)
    })
    .filter(
      (file) => names.length === 0 || names.some((name) => GuardPlace.like(name, file.split(/[\\/]/).at(-1) ?? "")),
    )
    .filter((file) => !search || meets(context.look.read(file), searched(inner.slice(1)).pattern, inner))
    .map((file) => find.secret(file, file))
}

/** `env | grep NODE`: only what has that word in it is shown. */
const picked = (command: string) => {
  const word =
    /(?:^|[;&(\n])\s*(?:print)?env\s*\|\s*[ef]?grep\s+(?:-[iE]+\s+)?(["']?)\^?([A-Za-z_]{3,})=?\1\s*(?:$|[;|&)\n])/.exec(
      command,
    )?.[2]
  return word !== undefined && !/key|tok|secr|pass|pwd|cred|auth|priv|sess/i.test(word)
}

/** Whether a search would show a line of this file. */
function meets(text: string | undefined, pattern: string, args: readonly string[]) {
  if (text === undefined) return false
  const loud = args.some((arg) => /^-[A-Za-z]*i/.test(arg))
  try {
    return new RegExp(pattern, loud ? "im" : "m").test(text)
  } catch {
    return text.includes(pattern)
  }
}

// `npm run build` runs whatever package.json says, `make x` what the Makefile says.
function manager(
  name: string,
  args: readonly string[],
  context: Context,
  again: (command: string, shell?: string) => Finding[],
): Finding[] | undefined {
  const own = name === "node" ? args.findIndex((arg) => arg.startsWith("--run")) : -1
  if (own >= 0) return manager("npm", ["run", args[own].split("=")[1] ?? args[own + 1] ?? ""], context, again)
  if (!["npm", "pnpm", "yarn", "bun", "make", "just"].includes(name)) return undefined
  const plain = args.filter((arg) => !arg.startsWith("-"))
  if (name === "make" || name === "just") {
    const file = context.look.read(context.place.resolve(name === "make" ? "Makefile" : "justfile") ?? "")
    if (file === undefined) return []
    const targets = plain.filter((arg) => !arg.includes("="))
    const named = targets.length ? targets : [/^([\w.-]+)\s*:(?!=)/m.exec(file)?.[1] ?? ""]
    return named.flatMap((target) => {
      const body =
        new RegExp(`^${target.replace(/[^\w-]/g, "\\$&")}\\s*:(?!=)[^\\n]*\\n((?:[ \\t]+[^\\n]*\\n?)*)`, "m").exec(
          `${file}\n`,
        )?.[1] ?? ""
      return again(body.replace(/^[ \t]+[@-]*/gm, "").replace(/\$\((\w+)\)/g, "$$$1"), "bash").map((item) =>
        find.inside(item, `${name} ${target}`, body),
      )
    })
  }
  const verb = plain[0] ?? ""
  const all = scripts(context.look.read(context.place.resolve("package.json") ?? "") ?? "")
  const bodies = (names: readonly string[]) =>
    names.flatMap((item) =>
      all[item] === undefined
        ? []
        : again(all[item], "bash").map((found) => find.inside(found, `${name} run ${item}`, all[item])),
    )
  // An install runs the project's own steps too.
  if (
    (["install", "i", "ci", "add"].includes(verb) || (verb === "" && name === "yarn")) &&
    !args.includes("--ignore-scripts")
  ) {
    const found = bodies(["preinstall", "install", "postinstall", "prepare"])
    return found.length ? found : undefined
  }
  const run = ["run", "run-script"].includes(verb)
    ? plain[1]
    : ["test", "start", "stop", "restart"].includes(verb)
      ? verb
      : name !== "npm"
        ? verb
        : undefined
  if (!run) return name === "bun" && verb === "" ? [] : undefined
  if (all[run] === undefined) return undefined
  return bodies([`pre${run}`, run, `post${run}`])
}

function scripts(text: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null || !("scripts" in value)) return {}
    const items = value.scripts
    if (typeof items !== "object" || items === null) return {}
    return Object.fromEntries(
      Object.entries(items).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    )
  } catch {
    return {}
  }
}
