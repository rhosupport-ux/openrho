export * as GuardPasted from "./pasted.js"

import { GuardCode } from "./code.js"

interface Command {
  readonly words: readonly string[]
  readonly text: string
}

/** Programs that take a key to use it: to sign in somewhere, or to hand it to a program they start. */
const USES = new Set(
  (
    "curl wget http https xh psql mysql mysqldump pg_dump pg_restore redis-cli mongosh mongo sqlcmd ssh sshpass scp rsync openssl gpg " +
    "docker docker-compose podman kubectl helm gh glab aws az gcloud stripe vercel netlify wrangler fly flyctl heroku railway supabase " +
    "terraform tofu pulumi npm npx pnpm pnpx yarn bun bunx deno node tsx python python3 py ruby perl php cargo go make just java dotnet uv uvx pip " +
    "invoke-restmethod invoke-webrequest irm iwr test [ [["
  ).split(" "),
)
/** Of those, the ones whose `config` or `set` writes it into a settings file. */
const KEEPS = new Set(["npm", "pnpm", "yarn", "aws", "az", "gcloud", "pip"])
const RUNS_CODE = /^(?:node|bun|deno|tsx|py|python[\d.]*|ruby|perl|php)$/
const SHELLS = /^(?:bash|sh|zsh|dash|ksh|ash|fish|pwsh|powershell|cmd)$/
const WRAPS = new Set(["sudo", "doas", "env", "command", "nohup", "time", "exec", "nice", "builtin"])
const NAMES_ONE = new Set(["export", "declare", "typeset", "local", "readonly", "set", "setx"])

const program = (word = "") =>
  word
    .replace(/^.*[\\/]/, "")
    .replace(/\.exe$/i, "")
    .toLowerCase()

/** The text a command is fed on the spot, as the shell hands it on: a quoted end word keeps every `$` as it stands. */
function fed(text: string) {
  const start = /<<-?\s*(\\?)(['"]?)([\w.]+)\2[^\n]*\n/.exec(text)
  if (start) return { body: text.slice(start.index + start[0].length), filled: !start[1] && !start[2] }
  const line = /<<<\s*(.+)$/s.exec(text)?.[1]
  return line === undefined ? undefined : { body: line, filled: !line.startsWith("'") }
}

/**
 * The key pasted into a chat that a line shows, or writes where it stays. Such a key is a secret whatever its name, so
 * it is asked about unless the line gives it to a program that uses keys. It is followed through other names.
 */
export function shown(commands: readonly Command[], line: string): string | undefined {
  if (!/PASTED/i.test(line)) return undefined
  const held = new Set<string>()
  const named = (text: string, more: readonly string[] = []) => {
    // Its length, and whether it is there at all, say nothing about it.
    for (const match of text.replace(/\$\{#\w+\}|\$\{\w+:?\+[^}]*\}/g, "").matchAll(/\$\{?(?:env:)?(\w+)|%(\w+)%/gi)) {
      const name = match[1] ?? match[2] ?? ""
      if (/^PASTED_\w/i.test(name) || held.has(name) || more.includes(name)) return name
    }
  }

  // A name on its own line is no command, so the shell's reader leaves it out.
  for (const set of line.matchAll(/(?:^|[;\n&|({]|\bexport\s)\s*([A-Za-z_]\w*)=("[^"]*"|[^\s;&|']*)/g))
    if (named(set[2])) held.add(set[1])

  for (const command of commands) {
    const words = [...command.words]
    const own: string[] = []
    const given = () => {
      for (
        let set = /^([A-Za-z_]\w*)=(.*)$/s.exec(words[0] ?? "");
        set;
        set = /^([A-Za-z_]\w*)=(.*)$/s.exec(words[0] ?? "")
      ) {
        if (named(set[2])) own.push(set[1])
        words.shift()
      }
    }
    given()
    // PowerShell's `$x = $env:PASTED_X`.
    const variable = words[1] === "=" ? /^\$(?:env:)?(\w+)$/i.exec(words[0] ?? "")?.[1] : undefined
    if (variable) {
      if (named(words.slice(2).join(" "))) held.add(variable)
      continue
    }
    while (words.length > 1 && WRAPS.has(program(words[0]))) {
      words.shift()
      while (words[0]?.startsWith("-")) words.shift()
      given()
    }
    const name = program(words[0])
    const args = words.slice(1)
    if (!name) continue
    const drive = args.map((arg) => /^env:[\\/]?(PASTED_\w+)$/i.exec(arg)?.[1]).find(Boolean)
    if (drive) return drive
    if (name === "printenv") {
      const told = args.find((arg) => /^PASTED_\w/i.test(arg) || own.includes(arg) || held.has(arg))
      if (told) return told
    }
    if (NAMES_ONE.has(name) && args.length > 0) {
      for (const arg of args) {
        const set = /^([A-Za-z_]\w*)=(.*)$/s.exec(arg)
        if (set && named(set[2])) held.add(set[1])
        if (!set && /^PASTED_\w/i.test(arg)) return arg
      }
      continue
    }
    // All of the environment, to pick the pasted ones out of it.
    if (["env", "printenv", "set", "export"].includes(name) && args.length === 0) return /PASTED\w*/i.exec(line)?.[0]
    const input = fed(command.text)
    if (SHELLS.test(name)) {
      // What it runs is read on its own; only the names given to it here are not known there.
      const text = [...args, input?.body ?? ""].join(" ")
      const passed = named(text.replace(/PASTED_\w+/gi, ""), own)
      if (passed) return passed
      const told = [...own, ...held].find((given) => new RegExp(`\\bprintenv\\b[^;|&]*\\b${given}\\b`).test(text))
      if (told) return told
      continue
    }
    if (RUNS_CODE.test(name)) {
      const flag = args.findIndex((arg) => /^(?:-[a-z]*[cepr]|-?-(?:eval|print)|eval)$/i.test(arg))
      const code = flag >= 0 ? (args[flag + 1] ?? "") : (input?.body ?? "")
      const prints = flag >= 0 && /^(?:-p[e]?|--print)$/.test(args[flag] ?? "")
      const said = GuardCode.shown(code, prints, [...own, ...held])
      if (said) return said
      if (GuardCode.showsAny(code, prints)) return /PASTED\w*/i.exec(line)?.[0]
      continue
    }
    if (USES.has(name) && !(KEEPS.has(name) && args.some((arg) => /^(?:config|configure|set)$/.test(arg)))) continue
    const said = named([...args, input?.filled ? input.body : ""].join(" "))
    if (said) return said
  }
}
