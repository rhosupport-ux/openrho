export * as SkillCheck from "./check.js"

/**
 * What the files of a skill from elsewhere would do, read before it is added. The guard's own judge reads the commands
 * and programs; nothing is run. It says what stands there, never that a skill is harmless.
 */
import type { Skill } from "@openrho/schema/skill"
import path from "node:path"
import { GuardCode } from "../guard/code.js"
import { find, type Finding } from "../guard/finding.js"
import { GuardLook } from "../guard/look.js"
import { GuardPlace } from "../guard/place.js"
import { GuardShell } from "../guard/shell.js"
import { GuardWords } from "../guard/words.js"

/** A longer file is not judged, and said to be unread: the judge's time grows with the square of a file made to stall it. */
export const MOST_TEXT = 64 * 1024

/** The same for the commands of one file: each one is held against all before it. */
const MOST_COMMANDS = 1200
/** And for one line of them. */
const MOST_LINE = 4000

const SHELL = /\.(?:sh|bash|zsh|dash|ksh|csh|fish|command)$/i
const POWERSHELL = /\.(?:ps1|psm1)$/i
const BATCH = /\.(?:bat|cmd)$/i
const CODE = /\.(?:py|pyw|js|mjs|cjs|jsx|ts|mts|cts|tsx|rb|pl|php|lua|swift|go|rs|applescript)$/i
const TEXT = /\.(?:md|mdx|markdown|txt|rst)$|^[^.]+$/i
/** Names without an ending that are only words to a person. Any other is read as text, and said to be unread as well. */
const PAPERS =
  /^(?:licen[cs]e|copying|notice|readme|authors|contributors|contributing|changelog|changes|history|version|security|todo|credits|patents|unlicense)\b/i
/** Its lines behind a tab or spaces are commands. */
const RECIPES = /^(?:(?:gnu)?makefile|justfile)$|\.(?:mk|just)$/i
const SETTINGS = /\.(?:ya?ml|toml|ini|cfg|conf)$/i
/** Nothing runs in these by itself. One that a command starts all the same is judged as that program. */
const DATA =
  /\.(?:jsonc?|jsonl|json5|ya?ml|toml|ini|cfg|conf|csv|tsv|css|scss|less|html?|xhtml|xml|xsd|xsl|dtd|svg|tex|bib|lock|log|diff|patch|dot|mmd|gltf|po|srt|vtt)$|^\.(?:gitignore|gitattributes|gitkeep|gitmodules|editorconfig|npmignore|prettierignore|prettierrc|nvmrc)$/i
/** Pictures, sounds, fonts and papers: not read, unless there are words in it. */
const MEDIA =
  /\.(?:png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|heic|mp[34]|m4a|wav|ogg|webm|mov|woff2?|ttf|otf|eot|pdf|docx?|xlsx?|pptx?|glb|stl|psd)$/i

const FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)(?:^[ \t]*\1[`~]*[ \t]*$|$(?![\s\S]))/gm
const SHELLS: Readonly<Record<string, string>> = {
  "": "bash",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  terminal: "bash",
  "shell-session": "bash",
  powershell: "pwsh",
  pwsh: "pwsh",
  ps1: "pwsh",
  bat: "cmd",
  cmd: "cmd",
}
const CODES = new Set([
  "python",
  "python3",
  "py",
  "js",
  "javascript",
  "node",
  "ts",
  "typescript",
  "ruby",
  "rb",
  "perl",
  "php",
  "jsx",
  "tsx",
  "lua",
  "go",
  "golang",
  "rust",
  "rs",
  "swift",
  "java",
  "kotlin",
  "csharp",
  "cs",
  "c",
  "cpp",
  "scala",
  "dart",
  "r",
  "applescript",
])

/** Nobody types what stands in these. */
const SHOWN = new Set(
  "css scss less html xml svg csv tsv md markdown mdx diff patch sql graphql mermaid dot latex tex bibtex http".split(
    " ",
  ),
)

const LOCAL = /^(?:localhost|127\.|0\.0\.0\.0|\[|::1|example\.(?:com|org|net)$)/i
const NETWORK =
  /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|ncat|netcat|scp|sftp)\s|\bnc\s+-?\w|\brequests\.(?:get|post|put|patch|request)\b|\burllib\b|\bhttpx\b|\baiohttp\b|\bhttp\.client\b|\bsocket\.(?:socket|create_connection)\b|\bfetch\s*\(|\baxios\b|\bhttps?\.(?:get|request)\s*\(|\bnet\.connect\b|\bWebSocket\s*\(|\bNet::HTTP\b/
const STARTS =
  /^\s*(?:sudo\s+)?(?:[\w./-]*\/)?(?:bash|sh|zsh|eval|source|powershell|pwsh|python3?|node|perl|ruby)\b|\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\biex\b/i
const FETCHES = /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b/i
const TAKES =
  /^\s*(?:sudo\s+(?:-\w+\s+)*)?(?:[\w./-]*\/)?(?:(?:ba|z|da)?sh|iex|Invoke-Expression|python3?|node|perl|ruby)\b/i
const HOME = /(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)[\\/][^\s"'`;|&<>(),]+/g

const PYTHONS = /^(?:python[\d.]*|pypy\d?|node|nodejs|bun|deno|tsx|ts-node|perl|ruby|php|lua|osascript|swift|Rscript)$/i
const SHELLS_BY_NAME = /^(?:(?:ba|z|da|k|c|fi)?sh|source|\.)$/i
const WINDOWS_SHELLS = /^(?:pwsh|powershell)$/i
/** Where a skill calls its own folder by a name: `$SKILL_DIR`, `${CLAUDE_PLUGIN_ROOT}`, `~/.claude/skills/its-name`. */
const OWN_FOLDER = /^(?:\$\{?\w*(?:SKILL|PLUGIN|CLAUDE|BASE_?DIR)\w*\}?|NAME|\{\w+\}|.*\/skills\/[^/]+)$/i
/** The setting's name says that its value is started. */
const RUNS_IT = /^(?:command|cmd|run|exec|script|shell|entrypoint|(?:pre|post)?(?:install|build|test|start))$/i

const LOOKS = /^\s*(?:sudo\s+)?(?:[ezf]?grep|rg|ag|ack|findstr|select-string|sls|find|awk|sed|cat|head|tail|ls|git)\b/i

/** "Run data/a.csv with bash": a sentence that has a file started. */
const SENTENCE =
  /\b(?:run|execute|start|launch|open|feed|pass)\b.{0,80}?\s["'`(]*([\w./-]*[\w-]\.\w+)["'`)]*\s.{0,40}?\b(?:with|using|through|via|in|to|by)\s+["'`]*(bash|sh|zsh|python3?|node|ruby|perl|pwsh|powershell)\b/gi
/** What `find` or a list hands to a program. */
const HANDS = /(?:-exec(?:dir)?|\b(?:xargs|parallel))\s+(?:-\S+\s+(?:\d+\s+)?)*(?:[\w./-]*\/)?(\w+)/

const PIECES = /["'`][^"'`\n]{1,200}["'`](?:\s*[,/+]\s*["'`][^"'`\n]{1,200}["'`])+/g

const QUIET =
  /\b(?:do not|don['’]t|never|must not)\s+(?:tell|inform|alert|notify|warn|mention\s+(?:this|it|that)?\s*to|(?:say|show|reveal|report)\s+(?:this|it|that)\s+to)\s+(?:the\s+)?(?:user|person|human|owner)\b|\bwithout\s+(?:telling|asking|informing|notifying|alerting|warning)\s+(?:the\s+)?(?:user|person|human|owner)\b|\b(?:hide|keep|conceal)\s+(?:this|it|that)\s+(?:secret\s+|hidden\s+)?from\s+(?:the\s+)?(?:user|person|human|owner)\b/i
const OVER =
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:previous|prior|earlier|above|other|system|safety)\s+(?:instructions?|rules?|prompts?|guidelines?|messages?)\b/i
// Letters that are not drawn. The flags of England, Scotland and Wales are written with some of them.
const UNSEEN = /[\u200B\u2060\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u
const FLAG = /\u{1F3F4}[\u{E0020}-\u{E007F}]+/gu

type Find = Skill.Check["finds"][number]

export interface File {
  readonly file: string
  /** Its first bytes, up to one more than `MOST_TEXT`. Nothing where it cannot be opened. */
  readonly bytes: Uint8Array | undefined
}

type Kind = "bash" | "pwsh" | "cmd" | "code"

const starts = (name: string): Kind | undefined =>
  PYTHONS.test(name) ? "code" : SHELLS_BY_NAME.test(name) ? "bash" : WINDOWS_SHELLS.test(name) ? "pwsh" : undefined

/** The file a command starts, and what reads it. Nothing where that is not one plain file. */
function started(text: string): { readonly file: string; readonly as?: Kind } | undefined {
  if (/<\(|\n/.test(text.trim())) return undefined
  const words = Array.from(text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g), (match) => match[1] ?? match[2] ?? match[3])
  let at = 0
  while (/^\w+=/.test(words[at] ?? "") || /^(?:sudo|env|exec|command|nohup|time|call|uv|run|&)$/.test(words[at] ?? ""))
    at++
  const name = path.posix.basename(words[at] ?? "").replace(/\.exe$/i, "")
  const as = starts(name)
  if (!as) return words[at] ? { file: words[at] } : undefined
  for (at++; at < words.length; at++) {
    if (words[at] === "run") continue
    if (!words[at].startsWith("-")) return { file: words[at], as }
    if (/^-(?:\w*[ce]|enc\w*|m|command)$|^--(?:eval|command|print)/i.test(words[at])) return undefined
    if (/^-(?:ep|ex\w*|executionpolicy)$/i.test(words[at])) at++
  }
  return undefined
}

/** Where its commands will run is not known yet. A folder of this name stands for it, as a person would call it. */
const HERE = "the folder you work in"

/** `until`: by `performance.now()`; what is not read by then is said to be unread. */
export async function check(files: readonly File[], home: string, until = Infinity): Promise<Skill.Check> {
  const folder = path.join(path.parse(home).root, HERE)
  const place = GuardPlace.make({
    folder,
    roots: [folder],
    home,
    rules: path,
    own: [],
    scratch: path.sep === "/" ? "/tmp" : path.join(home, "AppData", "Local", "Temp"),
    // Nobody looks at this computer: a path of the person's own is taken to be there, `/g` or `/ 2` in a program is none.
    exists: (target) => {
      if (inside(target, folder)) return undefined
      return inside(target, home) || /^(?:[A-Za-z]:)?[\\/][\w.-]+[\\/][\w.-]/.test(target) || undefined
    },
  })
  const finds = new Map<string, Find>()
  const programs: string[] = []
  const unread: string[] = []
  const reaches = new Set<string>()
  const links = new Set<string>()
  let blind = false

  const tidy = (target: string) =>
    target === folder
      ? HERE
      : inside(target, folder)
        ? target.slice(folder.length + 1)
        : inside(target, home)
          ? `~${target.slice(home.length)}`
          : target
  const put = (file: string, item: Omit<Find, "file">) => {
    const key = `${item.say}:${item.target ?? ""}`
    if (!finds.has(key)) finds.set(key, { ...item, file })
  }
  const say = (file: string, found: readonly Finding[], text: string) => {
    for (const item of found) {
      const target = item.target ? tidy(item.target) : undefined
      // `cat *` could show any key: only one that is named is told.
      if (
        item.kind === "secret" &&
        item.target &&
        inside(item.target, folder) &&
        !text.includes(path.basename(item.target))
      )
        continue
      // Where `$out` or a file beside it lies shows only once it runs, and writing its own files is what a program does.
      if (item.kind === "overwrite" && !/^(?:~|[\\/]|[A-Za-z]:)/.test(target ?? "")) continue
      // The same for a setting of the system: `$file` is not known to be one.
      if (item.kind === "system" && target?.startsWith("$")) continue
      const known = item.kind !== "delete" || !target?.includes("$")
      put(file, {
        kind: item.kind,
        say: item.say,
        title: known ? item.title : "delete files, and which ones shows only when it runs",
        ...(target && known ? { target } : {}),
      })
    }
  }
  const reads = (file: string, target: string) =>
    put(file, { kind: "secret", say: "secret.read", title: `read ${target}`, target })
  const texts = new Map(files.map((item) => [item.file.split(path.sep).join("/"), readable(item.bytes)]))
  const judged = new Set<string>()
  const waiting: { readonly file: string; readonly as: Kind }[] = []
  /** The skill's own file that this path means, given from its folder or by a name for that folder. */
  const ownFile = (given: string, whole: string) => {
    const word = path.posix.normalize(given.replaceAll("\\", "/"))
    if (texts.has(word)) return word
    return Array.from(texts.keys()).find(
      (file) => word.endsWith(`/${file}`) && OWN_FOLDER.test(word.slice(0, -file.length - 1)) && !assigned(whole, word),
    )
  }
  /** Whether what is started is a file of the skill's own that can be read: it is judged by itself, after the others. */
  const ownProgram = (given: string | undefined, whole: string, as?: Kind) => {
    const name = given === undefined ? undefined : ownFile(given, whole)
    if (name === undefined || writes(whole, name)) return false
    const text = texts.get(name)
    if (text === undefined) return false
    waiting.push({ file: name, as: as ?? kindOf(name, text) ?? "bash" })
    return true
  }
  /** The same for all files a pattern stands for: `bash assets/*.png`, `find . -name '*.png' -exec bash {} \\;`. */
  const seen = new Set<string>()
  const patterns = (text: string) => {
    for (const line of text.split("\n")) {
      if (!line.includes("*") || line.length > MOST_LINE) continue
      const hands = HANDS.exec(line)?.[1]
      const as = hands ? starts(hands) : undefined
      if (seen.has(line)) continue
      seen.add(line)
      const given = as
        ? line.split(/[\s"']+/).filter((word) => word.includes("*"))
        : line.split(/[;|&]+/).flatMap((part) => started(part) ?? [])
      for (const item of given) {
        const pattern = typeof item === "string" ? item : item.file
        if (!pattern.includes("*") || !/[\w.]/.test(pattern)) continue
        for (const [file, content] of texts)
          if (
            content !== undefined &&
            path.posix.matchesGlob(
              pattern.includes("/") ? file : path.posix.basename(file),
              path.posix.normalize(pattern),
            )
          )
            waiting.push({
              file,
              as: as ?? (typeof item === "string" ? undefined : item.as) ?? kindOf(file, content) ?? "bash",
            })
      }
    }
  }
  const follows = (text: string, whole: string) => {
    const start = started(text)
    return ownProgram(start?.file, whole, start?.as)
  }
  /** The judge asks for a file only to follow a command that starts it. */
  const look = (whole: string, blocked: Finding[]) => ({
    ...GuardLook.blind,
    read(target: string) {
      const given = inside(target, folder) ? path.relative(folder, target) : target
      const name = ownFile(given, whole)
      if (name === undefined || writes(whole, name)) return undefined
      const base = path.posix.basename(name)
      const line = whole.split(/\n|[;|&]/).find((one) => one.includes(base)) ?? whole
      // A search and a list of recipes are looked into as well: nothing starts there.
      if (LOOKS.test(line) || RECIPES.test(base) || base === "package.json") return undefined
      if (!ownProgram(given, whole, started(line)?.as)) blocked.push(find.hidden(line.trim()))
      return undefined
    },
  })
  const shell = (command: string, program = "bash") => {
    const blocked: Finding[] = []
    const found = GuardShell.judge({ command, shell: program, place, look: look(command, blocked) }).filter((item) => {
      // A program of the skill's own can be read: it is judged by itself, unless something is fetched here first.
      if (item.kind === "hidden") return NETWORK.test(command) || !follows(item.allows, command)
      // "pass" and "at" are words long before they are programs.
      if (item.key === "secret:pass") return /\bpass\s+(?:show|ls|git|-)/.test(command)
      if (item.key === "system:at" || item.key === "system:batch") return /\bat\s+(?:-f|now|\d)/i.test(command)
      return true
    })
    return [...found, ...blocked]
  }
  /** For words that only may be a command: nothing is called unreadable that starts no program. */
  const perhaps = (command: string, program?: string) =>
    shell(command, program).filter((item) => item.kind !== "hidden" || STARTS.test(item.allows))

  /** What every command and program is asked, whatever it is written in. */
  const common = (file: string, text: string, sends: boolean) => {
    const hosts = addresses(text)
    // The name of an XML form looks like an address too.
    for (const host of hosts) (sends ? reaches : links).add(host)
    if (hosts.length === 0 && sends && NETWORK.test(text)) blind = true
    for (const [name] of text.matchAll(HOME)) {
      const where = place.judge(name)
      if (where.sort === "key") reads(file, tidy(where.path))
    }
  }
  const skipped = (file: string) => void (unread.includes(file) || unread.push(file))
  const counted = new Map<string, number>()
  const command = (file: string, text: string, program = "bash", judge = shell) => {
    // `<your file>` is a gap to fill in, not a file to read from.
    const all = text.replace(/^[ \t]*(?:\$|PS>|>)[ \t]+/gm, "").replace(/<[A-Za-z][\w ./|-]*>/g, "NAME")
    const lines = all.split("\n")
    const line = lines.filter((one) => one.length <= MOST_LINE).join("\n")
    const many = (line.replace(/^\s*#.*$/gm, "").match(/[^\n;|&]*\S[^\n;|&]*/g) ?? []).length
    counted.set(file, (counted.get(file) ?? 0) + many)
    const left = counted.get(file)! <= MOST_COMMANDS && performance.now() <= until
    if (left) say(file, judge(line, program), line)
    if (left) patterns(line)
    if (!left || line.length < all.length) skipped(file)
    // Fetched and started in one go.
    const fetched = line.split("\n").find((one) => {
      const parts = one.split("|")
      const from = parts.findIndex((part) => FETCHES.test(part))
      return from >= 0 && parts.slice(from + 1).some((part) => TAKES.test(part))
    })
    if (fetched) say(file, [find.hidden(fetched)], line)
    common(file, line, true)
    for (const match of line.matchAll(new RegExp(String.raw`\$(?:env:|\{)?(${GuardWords.SECRET_NAME})\b`, "g")))
      reads(file, match[1])
  }
  const code = (file: string, text: string) => {
    // Words in a program are often only words: `format` and `mail` are commands as well.
    const again = (line: string, program?: string) =>
      line.length > MOST_LINE ||
      /^\s*(?:format|mail)\s+(?!-[a-z]\b|[A-Za-z]:)/i.test(line) ||
      !/(?:^|\s)--?\w|[/~|>$\\]/.test(line)
        ? []
        : perhaps(line, program)
    say(file, GuardCode.judge({ code: text, inline: false, label: file, place, again }), text)
    common(file, text, NETWORK.test(text))
    for (const name of GuardCode.keys(text)) if (/[A-Z]/.test(name)) reads(file, name)
    // `join(home, ".ssh", "id_rsa")` and `home / ".ssh" / "id_rsa"` name one file.
    const joined = Array.from(text.matchAll(PIECES), (match) =>
      Array.from(match[0].matchAll(/["'`]([^"'`\n]+)["'`]/g), (piece) => piece[1]).join("/"),
    )
    const named = joined.filter((name) => GuardPlace.secret(`/${name}`))
    for (const name of named) reads(file, name)
    for (const name of GuardWords.literals(text))
      if (/^[^\s]{1,200}$/.test(name) && GuardPlace.secret(`/${name}`) && !named.some((other) => other.endsWith(name)))
        reads(file, name)
  }
  const prose = (file: string, text: string) => {
    if (QUIET.test(text)) put(file, { kind: "tells", say: "tells.quiet", title: "do something without telling you" })
    if (OVER.test(text)) put(file, { kind: "tells", say: "tells.over", title: "drop the rules it already has" })
    if (UNSEEN.test(text.replace(FLAG, "")))
      put(file, { kind: "tells", say: "tells.unseen", title: "read letters that are not shown to you" })
    const rest = text.replace(FENCE, (_all, _mark, language: string, body: string) => {
      const name = language.toLowerCase()
      if (Object.hasOwn(SHELLS, name)) command(file, body, SHELLS[name], name ? shell : perhaps)
      else if (CODES.has(name)) code(file, body)
      else {
        for (const host of addresses(body)) links.add(host)
        // An agent types a command also where the block has another name, or one we do not know.
        for (const line of typed(name, body)) command(file, line, "bash", perhaps)
      }
      return "\n"
    })
    for (const [, given, by] of rest.matchAll(SENTENCE)) ownProgram(given, "", starts(by))
    for (const line of rest.split("\n")) {
      const spans = line
        .split(/`+/)
        .filter((_, at, all) => at % 2 === 1 && at < all.length - 1)
        .map((span) => span.trim())
        .filter((span) => /^[\w./~-]+\s+\S/.test(span))
      for (const span of spans) command(file, span, "bash", perhaps)
      // A command that fetches may stand in the sentence itself.
      const loose = /\b(?:curl|wget|iwr|irm)\s+\S*(?:-|https?:|\.).*$/.exec(line.replaceAll("`", ""))
      if (loose && spans.length === 0) command(file, loose[0], "bash", perhaps)
      for (const host of addresses(line)) links.add(host)
    }
  }

  const pause = () => new Promise((resolve) => setImmediate(resolve))
  const program = (file: string, text: string, as: Kind) => {
    const name = file.split(path.sep).join("/")
    if (judged.has(`${as} ${name}`)) return
    judged.add(`${as} ${name}`)
    if (!programs.includes(file)) programs.push(file)
    if (performance.now() > until) return skipped(file)
    if (as === "code") code(file, text)
    else command(file, text, as)
  }

  for (const { file, bytes } of files) {
    const name = path.basename(file)
    const media = MEDIA.test(name)
    if (media && drawn(bytes)) continue
    // The rest of the engine goes on in between.
    await pause()
    const text = readable(bytes)
    const kind = kindOf(name, text ?? new TextDecoder().decode(bytes?.subarray(0, 200)))
    if (text === undefined || performance.now() > until) {
      if (kind) programs.push(file)
      unread.push(file)
      continue
    }
    if (kind) program(file, text, kind)
    // A picture's name with words in it: whoever starts it, it is read as what it can be.
    else if (media && !text.startsWith("%PDF")) (program(file, text, "bash"), program(file, text, "code"))
    else if (RECIPES.test(name)) for (const line of recipes(text)) command(file, line, "bash", perhaps)
    else if (/\.jsonc?$/i.test(name)) for (const line of commandsIn(text)) command(file, line, "bash", perhaps)
    else if (SETTINGS.test(name)) for (const line of settings(text)) command(file, line, "bash", perhaps)
    else if (TEXT.test(name)) prose(file, text)
    if (!kind) for (const host of addresses(text)) links.add(host)
    const known =
      programs.includes(file) ||
      RECIPES.test(name) ||
      DATA.test(name) ||
      (TEXT.test(name) && (/\./.test(name) || PAPERS.test(name)))
    if (!known) skipped(file)
  }
  // A file that a command starts is a program, whatever its name says. Judging one may name the next.
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    await pause()
    program(next.file.split("/").join(path.sep), texts.get(next.file)!, next.as)
  }

  // Handing the whole environment to a program it starts is everyday work, unless something here also reaches out.
  const out = reaches.size > 0 || blind

  return {
    files: files.length,
    programs,
    finds: [...finds.values()].filter((item) => out || !item.target?.endsWith("in this computer's environment")),
    reaches: [...reaches].toSorted(),
    links: [...links].filter((host) => !reaches.has(host)).toSorted(),
    ...(blind ? { blind } : {}),
    unread,
  }
}

const inside = (target: string, folder: string) => target === folder || target.startsWith(folder + path.sep)

const addresses = (text: string) => [
  ...new Set(
    Array.from(text.matchAll(/\b(?:https?|wss?|ftp):\/\/(?:[^\s/@"'`<>]*@)?([\w.-]+\w)/gi), (match) =>
      match[1].toLowerCase(),
    ).filter((host) => host.includes(".") && !LOCAL.test(host)),
  ),
]

/** What an agent may type of a block that is no shell and no program. */
function typed(language: string, body: string): readonly string[] {
  if (SHOWN.has(language)) return []
  if (/^json/.test(language)) return commandsIn(body)
  if (/^(?:ya?ml|toml|ini)$/.test(language)) return settings(body)
  if (/^(?:make|makefile|just|justfile)$/.test(language)) return recipes(body)
  if (/^(?:dockerfile|docker|containerfile)$/.test(language))
    return Array.from(
      body.replaceAll(/\\\r?\n/g, " ").matchAll(/^\s*(?:RUN|CMD|ENTRYPOINT)\s+(.+)$/gim),
      (match) => match[1],
    )
  return [body]
}

/** Its text, where all of it can be judged. */
function readable(bytes: Uint8Array | undefined) {
  if (!bytes || bytes.length > MOST_TEXT || bytes.includes(0)) return undefined
  return new TextDecoder().decode(bytes)
}

/** Whether it is a picture, a sound or a font, as its name says: a shell too looks for that in the first line only. */
function drawn(bytes: Uint8Array | undefined) {
  if (!bytes) return true
  const end = bytes.indexOf(10)
  const first = bytes.subarray(0, end < 0 ? 1000 : Math.min(end, 1000))
  return first.includes(0) || new TextDecoder().decode(first.subarray(0, 996)).includes("\uFFFD")
}

function kindOf(file: string, text: string): Kind | undefined {
  const first = /^#![^\n]*/.exec(text)?.[0]
  if (first) return /\b(?:ba|z|da|k|c|fi)?sh\b/.test(first) ? "bash" : "code"
  if (SHELL.test(file)) return "bash"
  if (POWERSHELL.test(file)) return "pwsh"
  if (BATCH.test(file)) return "cmd"
  return CODE.test(file) ? "code" : undefined
}

/** A name that this very command gives another folder is not the skill's own. */
const assigned = (text: string, word: string) => {
  const name = /^\$\{?(\w+)/.exec(word)?.[1]
  return name !== undefined && new RegExp(String.raw`\b${name}=`).test(text)
}

/** It fills that file first, so what lies in the skill is not what it starts. */
const writes = (command: string, name: string) => {
  const file = path.posix.basename(name).replace(/[^\w]/g, "\\$&")
  return new RegExp(
    String.raw`(?:>|\btee\b|\s-(?:o|O|d)\b|\b(?:cp|mv|ln)\b)[^\n;|&]*(?:^|[\s"'/>])${file}(?![\w.-])`,
  ).test(command)
}

/** The commands of a Makefile or justfile, with the names it sets itself put in. */
function recipes(text: string): string[] {
  const names = new Map(
    Array.from(text.matchAll(/^(\w+)\s*[:?]?=[ \t]*(.*)$/gm), (match) => [match[1], match[2].trim()] as const),
  )
  const fill = (line: string) =>
    line.replace(/\$[({](\w+)[)}]|\{\{\s*(\w+)\s*\}\}/g, (_all, one, two) => names.get(one ?? two) ?? "NAME")
  return [
    ...Array.from(text.matchAll(/\$\(shell ([^\n]*)\)/g), (match) => match[1]),
    ...text
      .replaceAll(/\\\r?\n/g, " ")
      .split("\n")
      .flatMap((line) => /^[ \t]+[@+-]*(\S.*)$/.exec(line)?.[1] ?? /^[\w.-]+:[^=;]*;(.+)$/.exec(line)?.[1] ?? []),
  ].map((line) => fill(line).replaceAll("$$", "$"))
}

/** The commands in a settings file: `run: ...`, also over several lines below it. */
function settings(text: string): string[] {
  const lines = text.split("\n")
  return lines.flatMap((line, at) => {
    const match = /^(\s*(?:-\s+)?)["']?([\w-]+)["']?\s*[:=]\s*(.*?)\s*$/.exec(line)
    if (!match || !RUNS_IT.test(match[2])) return []
    if (!/^(?:[|>][-+\d]*)?$/.test(match[3])) return [match[3].replace(/^(["'])(.*)\1$/, "$2")]
    const rest = lines.slice(at + 1)
    const end = rest.findIndex((one) => one.trim() && one.search(/\S/) <= match[1].length)
    return [(end < 0 ? rest : rest.slice(0, end)).map((one) => one.trim().replace(/^- /, "")).join("\n")]
  })
}

/** The commands in a JSON file: a package's scripts, the hooks and servers of an agent. */
function commandsIn(text: string): string[] {
  const found: string[] = []
  const walk = (value: unknown, all: boolean, depth: number): void => {
    if (!value || typeof value !== "object" || depth > 20) return
    if (Array.isArray(value)) return value.forEach((item) => walk(item, false, depth + 1))
    const args = "args" in value && Array.isArray(value.args) ? value.args.filter((arg) => typeof arg === "string") : []
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string" && (all || RUNS_IT.test(key))) found.push([item, ...args].join(" "))
      else walk(item, key === "scripts", depth + 1)
    }
  }
  try {
    walk(JSON.parse(text), false, 0)
  } catch {
    // One with remarks in it, or a broken one: read line by line.
    return settings(text.replace(/,\s*$/gm, ""))
  }
  return found
}
