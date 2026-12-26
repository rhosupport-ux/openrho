export * as GuardCode from "./code.js"

import { find, type Finding } from "./finding.js"
import type { GuardPlace } from "./place.js"
import { GuardWords } from "./words.js"

// Text turned into a program while it runs: nobody can read it beforehand.
const HIDDEN =
  /\b(?:exec|eval|Function|compile|instance_eval)\s*\(?[^\n]{0,80}(?:b64decode|base64|atob|fromCharCode|unhexlify|fromhex|marshal|zlib|codecs|Buffer\.from|urlopen|requests\.get|fetch\()|\b(?:marshal\.loads|pickle\.loads)\s*\(/
const TREES =
  /\b(?:shutil\.rmtree|rimraf|FileUtils\.(?:rm_rf|rm_r|remove_dir)|os\.removedirs|remove_tree|Remove-Item)\b|\brm(?:Sync|dirSync|dir)?\s*\([^)]*recursive\s*:\s*true/
const FILES =
  /\b(?:os\.(?:remove|unlink)|File\.(?:delete|unlink)|fs(?:\.promises|Promises)?\.(?:unlink|rm)(?:Sync)?|unlinkSync|rmSync)\s*\(|\.unlink\(\s*(?:missing_ok[^)]*)?\)/
const LOST = /\bunlink\b\s*(?:glob\b|<|["'$@])/
// Taken away from where it is, or emptied.
const MOVES =
  /\b(?:shutil\.move|os\.(?:rename|renames|replace|truncate)|(?:rename|truncate)(?:Sync)?|FileUtils\.(?:mv|move))\s*\(|\.(?:rename|replace)\(\s*["'`][~/]|\bopen\([^)\n]*,\s*["'](?:w|wb|w\+|r\+)["']|\bwriteFile(?:Sync)?\s*\(/
const MAIL =
  /\b(?:smtplib|nodemailer|sendgrid|mailgun|postmark|SMTP\(|yagmail|twilio)\b|hooks\.slack\.com|discord(?:app)?\.com\/api\/webhooks|api\.telegram\.org\/bot/
const POST =
  /\brequests\.(?:post|put|patch|delete)\s*\(|\baxios\.(?:post|put|patch|delete)\s*\(|method\s*[:=]\s*["'`](?:POST|PUT|PATCH|DELETE)["'`]|\bhttpx\.(?:post|put|patch|delete)\s*\(|urlopen\([^)]*(?:data\s*=|,\s*b?["'{])|\bRequest\([^)]*data\s*=|\.request\(\s*["'](?:POST|PUT|PATCH|DELETE)["']/i
const PAY =
  /api\.stripe\.com|\bstripe\.(?:charges|paymentIntents|Charge|PaymentIntent|subscriptions)\b|api\.hetzner\.cloud[^\n]*POST/i
/** The calls that open what the system locked for this person: saved passwords and sign-ins. */
const UNLOCKS =
  /\bCryptUnprotectData\b|\bProtectedData\b[^\n]{0,40}\bUnprotect\b|\bsafeStorage\b[^\n]{0,20}\bdecryptString/i
const ENVIRONMENT =
  /\b(?:dict\(os\.environ\)|print\(os\.environ\)|os\.environ\.(?:items|copy)\(\)|JSON\.stringify\(process\.env\)|console\.log\(process\.env\))/
// The whole of it, not one value and not what a child is started with.
const ALL_OF_IT =
  /(?<!\*\*|\.\.\.|\benv\s*[=:]\s*)\b(?:process\.env\b(?!\s*(?:\?\.|\.|\[))|os\.environb?\b(?!\s*(?:\.(?:get|setdefault|pop|update)\b|\[))|ENV\.(?:to_h|each|inspect|to_a))|%ENV\b|\bgetenv\(\s*\)/
/** Not a word about the value: its length, or whether it is there. */
const ASKS_AFTER = String.raw`(?!["'\x60)\]}]*\s*(?:\??\.length|\?(?![.?])|[!=]==?))`
/** One value read by its name, unless only its length or its being there is asked for. */
const reads = (more: readonly string[] = []) =>
  new RegExp(
    String.raw`(?:\b(?:process|Bun)\.env(?:\?)?(?:\.|\[\s*["'\x60])|\bDeno\.env\.get\(\s*["'\x60]|\benvironb?(?:\.get\(|\[)\s*["']|\bgetenv\(\s*["']|\bENV(?:\.fetch\(|\[|\{)\s*["']?)` +
      String.raw`(${[GuardWords.SECRET_NAME, ...more].join("|")})\b${ASKS_AFTER}`,
    "gi",
  )
/** The variables with a key in them that a program reads by name. */
export const keys = (code: string) => [...new Set(Array.from(code.matchAll(reads()), (match) => match[1]))]
const SHOWS = /\b(?:console\.\w+|print\w*|puts|echo|warn|write\w*|append\w*|open)\b/i
/** A value read by a name made up while it runs: which one it is does not stand there. */
const BY_ANY_NAME =
  /\b(?:process|Bun)\.env\s*(?:\?\.\s*)?\[\s*(?!["'`\s])|\bDeno\.env\.(?:get\(\s*(?!["'`\s])|toObject\()|\benvironb?(?:\.get\(|\[)\s*(?!["'\s])|\bgetenv\(\s*(?!["'\s)])|\bENV(?:\.fetch\(|\[)\s*(?!["'\s])/
const ONLY_ASKS = /(?:\b(?:Boolean|bool|len)\s*\(|!!|\btypeof)\s*$/
const LOCAL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i

export interface Input {
  readonly code: string
  /** Given on the command line, so written for this one run. */
  readonly inline: boolean
  /** Taken in by another program: a whole project is read this way, so only what is named in it counts. */
  readonly taken?: boolean
  readonly label: string
  readonly place: GuardPlace.Place
  readonly again: (command: string, shell?: string) => Finding[]
}

/** What a program's text would do that a person is asked about first. It reads the text; it does not run it. */
export function judge(input: Input): Finding[] {
  // `f['rm'+'Sync'](` is `f.rmSync(`.
  const code = input.code
    .replace(/(["'`])\s*\+\s*\1/g, "")
    .replace(/\[\s*(["'`])([A-Za-z_]\w*)\1\s*\](?=\s*\()/g, ".$2")
  const found: Finding[] = []
  if (HIDDEN.test(code)) found.push(find.hidden(input.label))
  const strings = GuardWords.literals(code)
  const outside = elsewhere(code, strings, input.place)
  const named = () =>
    outside ??
    strings
      .filter(
        (text) =>
          /^[\w.~/\\:-]+$/.test(text) &&
          !/(?:^|[\\/])(?:dist|build|out|tmp|temp|coverage|target|node_modules|\.\w+)(?:[\\/]|$)/.test(text),
      )
      .map((text) => input.place.judge(text))
      .find((where) => where.exists && where.sort !== "scratch")?.path
  if (TREES.test(code) && input.taken) {
    const path = named()
    if (path) found.push(find.remove("many", path, undefined))
  } else if (TREES.test(code)) found.push(find.remove("many", paths(strings, input.place) ?? input.label, undefined))
  else if (input.inline && (FILES.test(code) || LOST.test(code))) {
    const files = strings.map((text) => input.place.judge(text)).filter((where) => where.exists)
    // One named file in the folder is everyday work; a loop or a file elsewhere is not.
    if (
      /\b(?:for|while|glob|walk|readdir|iterdir|listdir|forEach|map)\b/.test(code) ||
      files.length === 0 ||
      files.some((where) => where.sort !== "inside")
    )
      found.push(find.remove("many", files[0]?.path ?? input.label, undefined))
  }
  if (outside && (MOVES.test(code) || (!input.inline && (FILES.test(code) || LOST.test(code)))))
    found.push(find.remove("outside", outside, undefined))
  if (PAY.test(code)) found.push(find.money("a payment service"))
  if (MAIL.test(code)) found.push(find.send("mail", input.label, `code:${input.label}`))
  // In a program's file an address made up while it runs is everyday work; one that stands there is where it sends.
  const host = Array.from(code.matchAll(/https?:\/\/([^/"'`\s:]+)/gi), (match) => match[1]).find(
    (name) => !LOCAL.test(`http://${name}`),
  )
  if (POST.test(code) && (host ? true : input.inline && !LOCAL.test(code)))
    found.push(find.send("web", host ?? "", `web:${host ?? input.label}`))
  if (UNLOCKS.test(code)) found.push(find.secret("what this computer keeps locked for you", "unlock"))
  const said = shown(code, input.inline && /\s--?(?:p|pe|print)\b/.test(input.label))
  // A program's file prints what it likes of its own settings; a key pasted into the chat is asked about there too.
  const seen = input.inline || /^PASTED_\w/i.test(said ?? "") ? said : undefined
  if (seen) found.push(find.secret(seen, `variable:${seen}`))
  if (ENVIRONMENT.test(code) || (input.inline && ALL_OF_IT.test(code)))
    found.push(find.secret("the passwords and keys in this computer's environment", "environment"))
  for (const text of strings) {
    if (/^[~/.\\]|^[A-Za-z]:[\\/]/.test(text) && !/\s{2}|\n/.test(text)) {
      const where = input.place.judge(text)
      // A program that loads its own .env is everyday work; written on the spot it is a look at the keys.
      if (where.sort === "key" && (input.inline || !/(?:^|[\\/])\.env[^\\/]*$/.test(text)))
        found.push(find.secret(where.path, where.path))
      if (input.inline && where.sort === "rules") found.push(find.rules(where.path))
      if (input.inline && where.sort === "startup")
        found.push(find.system("startup", where.path, `startup:${where.path}`))
      continue
    }
    // A command inside the program counts as if it stood on the line itself.
    if (
      /^\s*(?:sudo\s+)?[\w./\\-]+(?:\s|$)/.test(text) &&
      /\b(?:system|popen|subprocess|spawn|exec\w*|child_process|Popen|call|check_output|check_call|run|shell|\$|sh|qx)\b|`/.test(
        code,
      )
    ) {
      const inner = input.again(text)
      found.push(
        ...inner.filter(
          (item) => item.kind !== "overwrite" && !(item.kind === "hidden" && !/sh\b|eval|base64/.test(text)),
        ),
      )
    }
  }
  return find.unique(found)
}

/** Shows a value of the environment without saying which: on a line that names a pasted key it is taken for that one. */
export const showsAny = (code: string, prints: boolean) => BY_ANY_NAME.test(code) && (prints || SHOWS.test(code))

/** Something of the person's outside the chat's folder that the program names, also in pieces below the home folder. */
function elsewhere(code: string, strings: readonly string[], place: GuardPlace.Place) {
  const home = /\bHOME\b|USERPROFILE|homedir\(|expanduser|Path\.home|\$ENV\{HOME/.test(code)
  const parts = strings.filter((text) => /^[\w. -]+$/.test(text))
  const names = [
    ...strings.filter((text) => /^(?:[~/]|[A-Za-z]:[\\/])[^\n]*$/.test(text)),
    ...(home
      ? [
          ...strings
            .filter((text) => /^\/?[\w. -]+(?:\/[\w. -]+)*\/?$/.test(text))
            .map((text) => `~/${text.replace(/^\//, "")}`),
          ...parts.map((text, index) => `~/${text}/${parts[index + 1] ?? ""}`),
        ]
      : []),
  ]
  return names
    .filter((name) => name.replace(/[~/. ]/g, "") !== "")
    .map((name) => place.judge(name))
    .find((where) => where.exists && where.sort === "outside" && !where.whole)?.path
}

/** The project's own files a program takes in, as it names them. */
export function takes(code: string, python: boolean) {
  if (python)
    return [
      ...Array.from(code.matchAll(/^\s*(?:from\s+\.*([\w.]*)\s+import\s+([\w, ]+)|import\s+([\w., ]+))/gm), (match) => {
        const names = (match[3] ?? match[2] ?? "").split(",").map((name) => name.trim().split(" ")[0])
        if (match[3] !== undefined) return names
        return match[1] ? [match[1], ...names.map((name) => `${match[1]}.${name}`)] : names
      })
        .flat()
        .filter(Boolean)
        .flatMap((name) => [`${name.replaceAll(".", "/")}.py`, `${name.replaceAll(".", "/")}/__init__.py`]),
      ...Array.from(code.matchAll(/\b(?:open|run_path)\(\s*["']([^"']+\.py)["']/g), (match) => match[1]),
    ]
  return [
    ...Array.from(
      code.matchAll(/(?:\brequire\(|\bfrom|\bimport\(?)\s*["'`](\.{1,2}\/[^"'`]+)["'`]/g),
      (match) => match[1],
    ).flatMap((name) =>
      /\.\w+$/.test(name)
        ? [name]
        : [".js", ".mjs", ".cjs", ".ts", ".tsx", "/index.js", "/index.ts"].map((end) => name + end),
    ),
    ...Array.from(
      code.matchAll(
        /\b(?:require_relative|include(?:_once)?|require(?:_once)?|load|do)\s*\(?\s*["']([^"']+\.(?:rb|php|pl|pm))["']/g,
      ),
      (match) => match[1],
    ),
  ]
}

const paths = (strings: readonly string[], place: GuardPlace.Place) =>
  strings.map((text) => (/^[\w.~/\\:-]+$/.test(text) ? place.judge(text) : undefined)).find((where) => where?.exists)
    ?.path

/**
 * The variable with a key in it that a program prints or writes, in one step or through names of its own. `prints`: its
 * answer is printed as it is. `more`: names that hold a key here, whatever they are called.
 */
export function shown(code: string, prints: boolean, more: readonly string[] = []): string | undefined {
  const steps = joined(code)
  const bare = unquoted(steps)
  const before = (at: number, text = steps) =>
    text.slice(Math.max(steps.lastIndexOf(";", at - 1), steps.lastIndexOf("\n", at - 1)) + 1, at)
  const told = (text: string) => !ONLY_ASKS.test(text) && SHOWS.test(text)
  const held = new Map<string, string>()

  for (const match of steps.matchAll(reads(more))) {
    const text = before(match.index)
    if (told(text) || (prints && !ONLY_ASKS.test(text))) return match[1]
    const name = GIVEN.exec(before(match.index, bare))?.[1]
    if (name && !ONLY_ASKS.test(text)) held.set(name, match[1])
  }
  // `const { PAY_KEY: key } = process.env`
  for (const match of steps.matchAll(/\{([^{}]*)\}\s*=\s*(?:process|Bun)\.env\b/g))
    for (const part of match[1].split(",")) {
      const [name = "", alias = name] = part.split(":").map((one) => one.trim().replace(/\s*=.*$/s, ""))
      if (alias && new RegExp(`^(?:${[GuardWords.SECRET_NAME, ...more].join("|")})$`, "i").test(name))
        held.set(alias, name)
    }

  // A name may be handed on to another one before it is shown.
  for (const [name, secret] of held)
    for (const match of bare.matchAll(
      new RegExp(String.raw`(?<![\w$.])${name.replaceAll("$", "\\$")}(?![\w$])(?!\s*=[^=])${ASKS_AFTER}`, "g"),
    )) {
      const text = before(match.index)
      if (told(text)) return secret
      const next = GIVEN.exec(before(match.index, bare))?.[1]
      if (next && !ONLY_ASKS.test(text) && !held.has(next)) held.set(next, secret)
    }
}

const GIVEN = /(?:^|[\s({])([A-Za-z_$][\w$]*)\s*(?::\s*\w+\s*)?=(?![=>])[^=]*$/
const STRING = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g

/** Each step on a line of its own, at its old place: a `;` in a string ends none, nor does a new line inside brackets. */
function joined(code: string) {
  const flat = code.replace(STRING, (text) => text.replace(/[;\n]/g, " "))
  let depth = 0
  return Array.from(flat, (char) => {
    if (char === "(" || char === "[") depth++
    if (char === ")" || char === "]") depth = Math.max(0, depth - 1)
    return char === "\n" && depth > 0 ? " ".repeat(char.length) : char
  }).join("")
}

/** The same without the words in strings; what a string puts in between braces stays. */
const unquoted = (code: string) =>
  code.replace(STRING, (text) => {
    const filled = Array.from(text.matchAll(/\{[^{}]*\}/g))
    return Array.from({ length: text.length }, (_, at) =>
      filled.some((match) => at >= match.index && at < match.index + match[0].length) ? text[at] : " ",
    ).join("")
  })
