import { split } from "./command-words.js"

/** What a command is for, where that is worth its own word and sign. `rest` is the command without its program. */
export type CommandKind =
  | { readonly kind: "ssh"; readonly host: string; readonly rest: string }
  | { readonly kind: "test" | "build" | "install" }
  | { readonly kind: "git"; readonly rest: string }

/** Of several commands on one line, the one that says most about what is going on. */
const ORDER = ["ssh", "test", "build", "install", "git"] as const

export function commandKind(command: string): CommandKind | undefined {
  const found = split(command).flatMap((words) => one(words) ?? [])

  return ORDER.flatMap((kind) => found.filter((item) => item.kind === kind))[0]
}

/** Words that run the command named after them, with how many of their own arguments come first. */
const WRAPPERS: Readonly<Record<string, number>> = {
  sudo: 0,
  doas: 0,
  time: 0,
  nohup: 0,
  nice: 0,
  env: 0,
  npx: 0,
  bunx: 0,
  timeout: 1,
}

/** The flags of ssh, scp and rsync whose value is the next word. */
const VALUED = /^-[BbcDEeFIiJLlmOoPpQRSWw]$/

const program = (word: string) => (word.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "")

const plain = (args: readonly string[]) => args.filter((arg) => !arg.startsWith("-"))

function one(words: readonly string[]): CommandKind | undefined {
  const start = words.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word))

  if (start < 0) return undefined

  const name = program(words[start])
  const args = words.slice(start + 1)

  if (Object.hasOwn(WRAPPERS, name)) {
    const from = args.findIndex((arg) => !arg.startsWith("-"))

    return from < 0 ? undefined : one(args.slice(from + WRAPPERS[name]))
  }

  if (["bash", "sh", "zsh"].includes(name)) {
    const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg))

    return flag < 0 ? undefined : commandKind(args[flag + 1] ?? "")
  }

  if (name === "ssh" || name === "scp" || name === "sftp" || name === "rsync") return far(name, args)

  if (name === "git") {
    // `git -C folder status` names a folder first.
    const from = args.findIndex((arg, index) => !arg.startsWith("-") && !/^-[Cc]$/.test(args[index - 1] ?? ""))

    return { kind: "git", rest: from < 0 ? "" : args.slice(from).join(" ") }
  }

  if ((name === "python" || name === "python3") && args[0] === "-m") return one(args.slice(1))

  const kind = work(name, args)

  return kind && { kind }
}

function far(name: string, args: readonly string[]): CommandKind | undefined {
  const free = args.flatMap((arg, index) =>
    arg.startsWith("-") || VALUED.test(args[index - 1] ?? "") ? [] : [{ arg, index }],
  )
  // ssh names the computer first; a copy names it before a colon, and without one it stays here.
  const at = name === "ssh" || name === "sftp" ? free[0] : free.find((item) => /^[^/\\:]{2,}:/.test(item.arg))

  if (!at) return undefined

  return {
    kind: "ssh",
    host: at.arg.replace(/:.*$/, "").replace(/^.*@/, ""),
    rest: name === "ssh" ? args.slice(at.index + 1).join(" ") : [name, ...args].join(" "),
  }
}

function work(name: string, args: readonly string[]): "test" | "build" | "install" | undefined {
  const [verb = "", second = ""] = plain(args)

  if (["pytest", "unittest", "jest", "vitest", "rspec", "phpunit", "ctest"].includes(name)) return "test"

  if (["tsc", "xcodebuild", "msbuild"].includes(name)) return "build"

  if (name === "make") return /^(?:test|check)/.test(verb) ? "test" : verb === "install" ? "install" : "build"

  if (name === "node" && args.includes("--test")) return "test"

  // `bun run test:unit` and `npm test` are one thing: the script's name says what it is for.
  const script = verb === "run" ? second : verb

  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    if (/^test\b/.test(script) || script === "t") return "test"

    if (/^build\b/.test(script)) return "build"

    return ["install", "i", "add", "ci"].includes(verb) ? "install" : undefined
  }

  if (verb === "test")
    return ["go", "cargo", "deno", "dotnet", "mvn", "gradle", "playwright"].includes(name) ? "test" : undefined

  if (verb === "build" || verb === "package" || verb === "assemble")
    return ["go", "cargo", "dotnet", "mvn", "gradle", "vite", "docker"].includes(name) ? "build" : undefined

  if (name === "uv") return verb === "add" || verb === "sync" || second === "install" ? "install" : undefined

  if (verb === "install" || verb === "add" || (name === "go" && verb === "get"))
    return ["pip", "pip3", "apt", "apt-get", "dnf", "yum", "brew", "cargo", "go", "gem", "winget"].includes(name)
      ? "install"
      : undefined

  return undefined
}
