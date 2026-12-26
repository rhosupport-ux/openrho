export * as GuardBig from "./big.js"

import type { Guard } from "@openrho/schema/guard"
import { CodeModeInputBlocks } from "../codemode/input-blocks.js"
import { find, type Finding } from "./finding.js"

/**
 * When a job is big enough to say what it will use first: five helpers, five pieces a paid tool makes, or pieces that
 * pass a dollar together. It is a rule of words and numbers only, so it is the same on every computer.
 */
export const MANY = 5
export const DOLLAR = 1

/** How many of something a job will use: a number, or "unknown" when a loop decides it while it runs. */
export type Size = number | "unknown"

/** One kind of paid piece a job makes: how many, and what they cost. */
export interface Paid {
  /** What the paid tool makes. */
  readonly makes: Makes
  readonly size: Size
  /** What one piece costs at most, as our connector lists it. */
  readonly price?: number
  /** What all of this kind cost together, where the tools that make it list different prices. */
  readonly usd?: number
  /** Some of this kind has no price, so `usd` is the least they cost. */
  readonly atLeast?: boolean
}

/** What a job will use, as far as it is known before it starts. */
export interface Job {
  readonly helpers?: {
    readonly size: Size
    /** The model the helpers run on, where the job names one. */
    readonly model?: { readonly id: string; readonly local?: boolean }
    /** The helpers name more than one model, so which purse pays is not known before it runs. */
    readonly mixed?: boolean
    /** Every model the helpers name runs on this computer, so they cost nothing. */
    readonly local?: boolean
    /** What one helper has cost in this chat so far, when the chat knows. */
    readonly costEach?: number
  }
  readonly paid?: Paid
  /** The other kinds of paid piece the job makes, after `paid` names the biggest. */
  readonly also?: readonly Paid[]
  /** Where the money comes from, where the finding knows. */
  readonly purse?: Purse
  /** A Code Mode script, whose paid calls are the ones its card showed. */
  readonly script?: boolean
}

/** Where the money comes from: the plan, RHOBEAR credit, the person's own key, or nothing on this computer. */
export interface Purse {
  readonly kind: "plan" | "credit" | "key" | "local"
  readonly planFirst?: boolean
  readonly provider?: string
  readonly left?: number
  readonly unit?: "dollars" | "calls" | "credits"
  readonly calls?: number
}

/** What a person said yes to, so the same work is not asked again. */
export interface Agreed {
  readonly helpers?: Size
  readonly pieces?: Size
  /** The kinds of paid piece the yes was for, as one word: "picture" or "picture+video". */
  readonly makes?: string
  /** How many of each kind, when the job made more than one: the same total of a dearer kind is not the same job. */
  readonly parts?: readonly { readonly makes: string; readonly size: Size }[]
  /** The helpers' model, where the job named one: a yes on the plan is not a yes to the person's own key. */
  readonly model?: string
  /** Where the money came from: the plan, credit or a key. */
  readonly purse?: string
  /** What the whole job cost, where every part of it had a price. */
  readonly price?: number
  /** The yes was to a Code Mode script, so it covers the paid calls that script makes. */
  readonly script?: boolean
}

/** Whether this is a job the person is asked about before it starts. */
export function when(job: Job): boolean {
  // A model on the person's own computer costs nothing, however many helpers it starts.
  const helpers = job.helpers
  if (helpers !== undefined && helpers.model?.local !== true && helpers.local !== true && isMany(helpers.size))
    return true
  const paid = all(job)
  if (paid.length === 0) return false
  // A loop that decides how many, or many pieces of any kind, is a question on its own.
  if (paid.some((one) => isMany(one.size))) return true
  // Cheap pieces of several kinds that pass a dollar together are a question too.
  return paid.reduce((sum, one) => sum + spent(one).usd, 0) > DOLLAR
}

/** Whether a job has grown past twice what the person said yes to, or now spends on something they did not hear about. */
export function again(was: Agreed, job: Job, now = cost(job)): boolean {
  if (grew(was.helpers, job.helpers?.size)) return true
  // A yes to helpers on the plan is not a yes to the same helpers on the person's own key.
  if (was.model !== undefined && job.helpers !== undefined && was.model !== job.helpers.model?.id) return true
  // A yes given where credit paid also covers the call of that job which the plan pays.
  const cheaper = was.purse === "credit" && job.purse?.kind === "plan"
  if (was.purse !== undefined && job.purse !== undefined && !cheaper && was.purse !== purseName(job.purse)) return true
  const paid = all(job)
  if (paid.length === 0) return false
  // A kind nobody heard about is spend the person did not agree to, even at the same count.
  if (was.parts !== undefined) {
    for (const one of paid) {
      const part = was.parts.find((item) => item.makes === one.makes)
      if (part === undefined || grew(part.size, one.size)) return true
    }
  } else if (was.makes !== undefined && was.makes !== kinds(paid)) return true
  // The same kinds and counts can still cost more: a dearer tool of a kind nobody was shown.
  if (was.price !== undefined && (now === undefined || !now.known || now.usd > was.price * 2)) return true
  return grew(was.pieces, total(paid.map((one) => one.size)))
}

const grew = (was: Size | undefined, now: Size | undefined) => {
  if (now === undefined || was === "unknown") return false
  return was === undefined || now === "unknown" || now > was * 2
}

/** What a person agreed to, for the next job to be measured against. */
export function agreed(job: Job, price = cost(job)): Agreed {
  const paid = all(job)
  return {
    ...(job.helpers === undefined ? {} : { helpers: job.helpers.size }),
    ...(job.helpers?.model === undefined ? {} : { model: job.helpers.model.id }),
    ...(job.purse === undefined ? {} : { purse: purseName(job.purse) }),
    ...(job.script === true ? { script: true } : {}),
    ...(paid.length === 0 ? {} : { pieces: total(paid.map((one) => one.size)), makes: kinds(paid) }),
    ...(paid.length < 2 ? {} : { parts: paid.map((one) => ({ makes: one.makes, size: one.size })) }),
    ...(price === undefined || !price.known ? {} : { price: price.usd }),
  }
}

/** The purse as one word, so a yes to one is not a yes to another. */
const purseName = (purse: Purse) => purse.kind + (purse.provider === undefined ? "" : ":" + purse.provider)

/** What the whole job costs in dollars, and whether every part of it has a price. */
export function cost(job: Job): { usd: number; known: boolean } | undefined {
  const parts: { usd: number; known: boolean }[] = []
  const helpers = job.helpers
  // A model on this computer is free: it adds nothing, and it does not make the rest of the price unknown.
  if (helpers !== undefined && helpers.model?.local !== true) {
    if (typeof helpers.size === "number" && helpers.costEach !== undefined) {
      const usd = helpers.size * helpers.costEach
      parts.push(Number.isFinite(usd) ? { usd, known: true } : { usd: 0, known: false })
    } else if (helpers.size !== 0) parts.push({ usd: 0, known: false })
  }
  const paid = all(job)
  if (paid.length > 0) {
    const each = paid.map(spent)
    const usd = each.reduce((sum, part) => sum + part.usd, 0)
    parts.push({ usd: Number.isFinite(usd) ? usd : 0, known: each.every((part) => part.known) && Number.isFinite(usd) })
  }
  if (parts.length === 0) return undefined
  // Money is counted in cents, so a sum of prices is the same however it is added up.
  const sum = parts.reduce((total, part) => total + part.usd, 0)
  const usd = Math.round(sum * 100) / 100
  return {
    usd: Number.isFinite(usd) ? usd : 0,
    known: parts.every((part) => part.known) && Number.isFinite(sum),
  }
}

/** What one call costs at most, in dollars, as our own connector lists it for each tool; 0 is a tool that is free. */
export function listed(meta: Record<string, unknown> | undefined): number | undefined {
  const own = meta?.[ACCOUNT]
  if (typeof own !== "object" || own === null || !("price_usd" in own)) return undefined
  const price = own.price_usd
  return typeof price === "number" && Number.isFinite(price) && price >= 0 ? price : undefined
}

/** What a paid tool makes, as one word the card has its own sentence for. */
export type Makes = "picture" | "video" | "part" | "voice" | "transcript"

/** What a paid tool makes, from the name our own connector gives it: `image.generate` makes a picture. */
export function makes(server: string | undefined, tool: string, price?: number): Makes | undefined {
  if (server !== ACCOUNT || price === 0) return undefined
  return MAKES.find(([prefix]) => prefix.test(tool))?.[1]
}

/** Our own connector, whose tools spend the person's RHOBEAR account. */
export const ACCOUNT = "rhobear"

const MAKES: readonly (readonly [RegExp, Makes])[] = [
  [/^image[._]/, "picture"],
  [/^video[._]/, "video"],
  [/^(?:shaperho|asset3d)[._]/, "part"],
  [/^voices?[._]/, "voice"],
  [/^speech[._]/, "transcript"],
]

/** The English word for what a paid tool makes, in one and in many. */
const NOUNS: Record<Makes, readonly [string, string]> = {
  picture: ["picture", "pictures"],
  video: ["video", "videos"],
  part: ["3D part", "3D parts"],
  voice: ["voice", "voices"],
  transcript: ["transcript", "transcripts"],
}

/** What a paid tool makes, in English: "picture" or "pictures". */
export const noun = (makes: Makes, count: number) => NOUNS[makes][count === 1 ? 0 : 1]

/** Providers that run on this computer, where a model costs nothing. */
const LOCAL = new Set(["ollama", "lmstudio", "vllm", "llama.cpp", "llamacpp", "local"])

/** Whether a provider's models run on this computer. */
export const local = (providerID: string | undefined) => providerID !== undefined && LOCAL.has(providerID)

/** A tool a script may call that makes something paid, and what our connector lists it at. */
export interface PaidTool {
  /** The names a script writes it by: `rhobear.image_generate` and `rhobear_image_generate`. */
  readonly names: readonly string[]
  readonly makes: Makes
  readonly price?: number
}

/**
 * What a Code Mode script will use, read from its text before it runs: the helpers it starts, the paid pieces it asks
 * for, and the model it names. Where a loop decides while it runs how many there will be, the number is "unknown".
 */
export function reads(input: { readonly code: string; readonly paid: readonly PaidTool[] }): Job {
  // The program without its `// @input` blocks: a quote in a brief is text, not code.
  const parsed = CodeModeInputBlocks.parse(input.code)
  const written = parsed.ok ? parsed.code : input.code
  const code = plain(written)
  const count = counter(code, written)
  const at = (pattern: RegExp) => Array.from(code.matchAll(pattern), (match) => match.index ?? 0)
  // A helper called, and a helper passed as a value: `files.map(agent)` starts one for each file.
  const starts = Array.from(new Set([...at(HELPER), ...at(HELPER_REF)])).sort((left, right) => left - right)
  const helpers = starts.length > SITES ? ("unknown" as const) : total(starts.map((start) => helped(start, code, count)))
  const model = starts.length > SITES ? {} : named(written, code, starts)
  const groups = new Map<Makes, { size: Size; prices: (number | undefined)[]; spent: number; missing: boolean }>()
  for (const tool of input.paid) {
    // A tool may be written dotted, flattened, or by one of its bracket names; each call is counted once.
    const found = Array.from(
      new Set(
        tool.names.flatMap((name) =>
          calls(name).flatMap((call) => {
            const text = call.written ? written : code
            return Array.from(text.matchAll(call.pattern), (match) => match.index ?? 0).filter(
              (index) => !call.written || code[index] !== " ",
            )
          }),
        ),
      ),
    ).sort((a, b) => a - b)
    // Handed over as a value or taken out of its namespace, how often it is called is not in the text.
    const size =
      found.length > SITES || tool.names.some((name) => handed(name, code, written))
        ? ("unknown" as const)
        : total(found.map((index) => count(index)))
    if (size === 0) continue
    const group = groups.get(tool.makes) ?? { size: 0, prices: [], spent: 0, missing: false }
    const priced =
      typeof size === "number" && tool.price !== undefined && Number.isFinite(size * tool.price)
        ? size * tool.price
        : undefined
    const overflow = priced !== undefined && !Number.isFinite(group.spent + priced)
    groups.set(tool.makes, {
      size: total([group.size, size]),
      prices: [...group.prices, tool.price],
      spent: overflow ? group.spent : group.spent + (priced ?? 0),
      missing: group.missing || priced === undefined || overflow,
    })
  }
  // Every kind the script makes, biggest first, so the card names the biggest and lists the rest.
  const made = Array.from(groups, ([makes, group]): Paid => {
    const price = single(group.prices)
    // Two tools that make the same thing at different prices have no one price; their sum is what is known.
    const usd = price === undefined && group.prices.some((one) => one !== undefined) ? group.spent : undefined
    return {
      makes,
      size: group.size,
      ...(price === undefined ? {} : { price }),
      ...(usd === undefined ? {} : { usd, ...(group.missing ? { atLeast: true } : {}) }),
    }
  }).sort((left, right) => number(right.size) - number(left.size))
  return {
    ...(helpers === 0 ? {} : { helpers: { size: helpers, ...model } }),
    ...(made[0] === undefined ? {} : { paid: made[0] }),
    ...(made.length < 2 ? {} : { also: made.slice(1) }),
  }
}

interface Call {
  readonly pattern: RegExp
  /** A bracket name holds a string, which `code` blanks, so it is found in the written text and checked against it. */
  readonly written: boolean
}

/** A dot between two parts of a name, which a formatter may set on a line of its own; comments are blanks by now. */
const DOT = "\\s*(?:\\?\\.|\\.)\\s*"
const joined = (name: string) => name.split(".").map(escape).join(DOT)

/** Every way a script may write a call to this tool: dotted, flattened, or by one of its bracket names. */

function calls(name: string): Call[] {
  const parts = name.split(".")
  const dotted = { pattern: new RegExp(`(?<![\\w$])${joined(name)}\\s*\\(`, "g"), written: false }
  if (parts.length < 2) return [dotted]
  const head = parts[0]!
  const tail = parts.slice(1).join(".")
  const quote = (text: string) => [`"${text}"`, `'${text}'`, "`" + text + "`"].map(escape).join("|")
  return [
    dotted,
    // `rhobear["image_generate"]`
    {
      pattern: new RegExp(
        `(?<![\\w$])${escape(head)}\\s*(?:\\?\\.)?\\s*\\[\\s*(?:${quote(tail)})\\s*\\]\\s*(?:\\?\\.)?\\s*\\(`,
        "g",
      ),
      written: true,
    },
    // `["rhobear"]["image_generate"]`
    {
      pattern: new RegExp(
        `\\[\\s*(?:${quote(head)})\\s*\\]\\s*(?:\\?\\.)?\\s*\\[\\s*(?:${quote(tail)})\\s*\\]\\s*(?:\\?\\.)?\\s*\\(`,
        "g",
      ),
      written: true,
    },
    // `["rhobear"].image_generate`
    {
      pattern: new RegExp(`\\[\\s*(?:${quote(head)})\\s*\\]${DOT}${joined(tail)}\\s*\\(`, "g"),
      written: true,
    },
  ]
}

/**
 * Whether the script uses this tool other than by calling it: passed or kept as a value, as in `.map(tools.rhobear.x)`,
 * or destructured out of its namespace. The same holds for helpers, which `HELPER_REF` finds.
 */
function handed(name: string, code: string, written: string): boolean {
  if (new RegExp(`(?<![\\w$])${joined(name)}(?![\\w$])(?!\\s*\\()`).test(code)) return true
  const [head, ...rest] = name.split(".")
  if (rest.length === 0) return false
  if (astray(head!, code, written)) return true
  const tail = rest.join(".")
  if (picked(tail, code, written)) return true
  // `const gen = rhobear["image_generate"]`: the bracket name is a string, so it is read from the written text.
  const bracket = new RegExp(
    `(?<![\\w$])${escape(head!)}\\s*(?:\\?\\.)?\\s*\\[\\s*["'\`]${escape(tail)}["'\`]\\s*\\](?!\\s*(?:\\?\\.\\s*)?\\()`,
    "g",
  )
  if (Array.from(written.matchAll(bracket)).some((match) => code[match.index] !== " ")) return true
  // `const { image_generate } = tools.rhobear`
  const taken = new RegExp(`(?<![\\w$.])${escape(tail)}(?![\\w$])`)
  const from = new RegExp(`\\{([^{}]*)\\}\\s*=\\s*(?:tools\\s*\\??\\.\\s*)?${escape(head!)}(?![\\w$]|\\s*[.[])`, "g")
  return Array.from(code.matchAll(from)).some((match) => taken.test(match[1]!))
}

/** `tools[ns].image_generate`: which namespace a call goes to is worked out while the script runs. */
function picked(tail: string, code: string, written: string): boolean {
  const word = escape(tail)
  const same = new RegExp(
    `^\\s*(?:\\??\\.\\s*${word}(?![\\w$])|(?:\\?\\.)?\\s*\\[\\s*(?:["'\`]${word}["'\`]|[^"'\`\\s\\]]))`,
  )
  return Array.from(code.matchAll(/(?<![\w$.])tools\s*(?:\?\.)?\s*\[/g)).some((match) => {
    const open = match.index + match[0].length - 1
    const end = close(code, open)
    // Of a name written out only its closing quote is left here.
    if (code.slice(open + 1, end).replace(/["'`]/g, "").trim() === "") return false
    return same.test(written.slice(end + 1, end + 200))
  })
}

/**
 * Whether the script uses a namespace other than directly before a tool's own name: kept or handed on as a value,
 * renamed, asked for with `?.`, or indexed by something worked out while it runs. Which of its tools are called, and
 * how often, is then not in the text.
 */
function astray(head: string, code: string, written: string): boolean {
  const word = escape(head)
  // `const { rhobear: r } = tools`, also with its tools taken out of it there
  if (new RegExp(`(?<![\\w$.])${word}\\s*:\\s*(?:[\\w$]+|\\{[^{}]*\\})[^{}]*\\}\\s*=\\s*tools(?![\\w$.[])`).test(code))
    return true
  // `tools["rhobear"]` kept rather than gone into
  const bracket = new RegExp(`(?<![\\w$.])tools\\s*(?:\\?\\.)?\\s*\\[\\s*["'\`]${word}["'\`]\\s*\\](?!\\s*[.[])`, "g")
  if (Array.from(written.matchAll(bracket)).some((match) => code[match.index] !== " ")) return true
  const next = /\s*(\?\.|[^\s])?/y
  const pattern = /[^{}]*\}\s*=(?!=)/y
  return Array.from(code.matchAll(new RegExp(`(?<![\\w$.])(tools\\s*\\??\\.\\s*)?${word}(?![\\w$])`, "g"))).some(
    (match) => {
      const end = match.index + match[0].length
      next.lastIndex = end
      const after = next.exec(code)?.[1]
      if (after === "?.") return true
      if (after === ".") return false
      if (after === "[") {
        // Of a name written out only its closing quote is left here; a variable or a built name leaves more.
        const open = code.indexOf("[", end)
        return (
          code
            .slice(open + 1, close(code, open))
            .replace(/["'`]/g, "")
            .trim() !== ""
        )
      }
      const before = code.slice(0, match.index).trimEnd()
      // `const { list } = tools.rhobear` takes tools out by name, which `handed` reads; a rest or a computed name it cannot.
      const value = before.endsWith("=") ? before.slice(0, -1).trimEnd() : ""
      if (value.endsWith("}")) return /\.\.\.|\[/.test(value.slice(opening(value) + 1, -1))
      if (match[1] !== undefined) return true
      // Bare, it is a value only where one stands: not as a key, nor as a name in `const { rhobear } = tools`.
      if (after !== undefined && !";,)}]".includes(after) && !/^\s*\n/.test(code.slice(end, end + 80))) return false
      if (!/(?:[=(,]|\breturn)$/.test(before.slice(-8))) return false
      pattern.lastIndex = end
      return !pattern.test(code)
    },
  )
}

/** How often the helper at `index` runs. Where `const go = agent` renames it, as often as the other name is used. */
function helped(index: number, code: string, count: Counter, seen: readonly string[] = []): Size {
  const from = Math.max(0, index - 80)
  const before = code.slice(from, index).trimEnd()
  const value = !/^[\w$]+(?:\.start)?\s*\(/.test(code.slice(index, index + 80))
  if (!value || !/(?<![=!<>}\]\s])\s*=$/.test(before)) return count(index, value)
  const kept = /(?<![\w$.])(?:const|let|var)\s+([\w$]+)\s*=$/.exec(before)
  const name = kept?.[1]
  // Put anywhere else than in a new name, or through too many of them, it is not followed.
  if (kept === null || name === undefined || seen.length > 8 || seen.includes(name)) return "unknown"
  const declared = from + kept.index + kept[0].lastIndexOf(name)
  const uses = Array.from(
    code.matchAll(new RegExp(`(?<![\\w$.])${escape(name)}(?![\\w$])`, "g")),
    (match) => match.index,
  ).filter((use) => use !== declared)
  if (uses.length > SITES) return "unknown"
  return total(uses.map((use) => helped(use, code, count, [...seen, name])))
}

type Counter = (index: number, value?: boolean) => Size

/** The model the script names for its helpers, when it names the same one for all of them. */
function named(written: string, code: string, starts: readonly number[]) {
  const ids = starts.map((start) => {
    const call = /^agent(?:\.start)?\s*\(/.exec(code.slice(start, start + 32))
    if (call === null) return undefined
    const open = start + call[0].length - 1
    const list = argumentsOf(code, open)
    // `agent(prompt, options)` names the model in its second argument; `agent.start(options)` in its first.
    const options = code.startsWith("agent.start", start) ? list[0] : list[1]
    if (options === undefined) return undefined
    return modelIn(written, code, options)
  })
  const id = single(ids)
  if (id !== undefined) return { model: { id, local: local(id.split("/")[0]) } }
  if (!ids.some((one) => one !== undefined)) return {}
  // More than one model, or a model beside a helper that names none: which purse pays is not known, unless every
  // model named runs on this computer.
  return ids.every((one) => one !== undefined && local(one.split("/")[0]))
    ? { mixed: true as const, local: true as const }
    : { mixed: true as const }
}

/** The top-level arguments of the call whose `(` is at `open`, as spans of `code`. */
function argumentsOf(code: string, open: number): Span[] {
  const end = close(code, open)
  const list: Span[] = []
  let from = open + 1
  let depth = 0
  for (let index = from; index < end; index++) {
    const char = code[index]!
    if (OPENS.includes(char)) depth++
    else if (CLOSES.includes(char)) depth--
    else if (char === "," && depth === 0) {
      list.push({ from, to: index })
      from = index + 1
    }
  }
  list.push({ from, to: end })
  return list
}

/**
 * The model an options object names, read only at the top level of the object and only where `code` shows the word is
 * code: a `model:` in a prompt, label or schema text is not the helpers' model.
 */
function modelIn(written: string, code: string, span: Span): string | undefined {
  const from = span.from + Math.max(0, code.slice(span.from, span.to).search(/\S/))
  if (code[from] !== "{") return undefined
  const end = close(code, from)
  let start = from + 1
  let depth = 0
  const check = (to: number) => {
    const key = /^\s*model\s*:/.exec(code.slice(start, to))
    if (!key) return undefined
    const colon = start + key[0].length - 1
    return /^\s*(["'`])([^"'`#$]+)(?:#[^"'`$]*)?\1/.exec(written.slice(colon + 1))?.[2]
  }
  for (let index = from + 1; index < end; index++) {
    const char = code[index]!
    if (char === "," && depth === 0) {
      const found = check(index)
      if (found !== undefined) return found
      start = index + 1
      continue
    }
    if (OPENS.includes(char)) depth++
    else if (CLOSES.includes(char)) depth--
  }
  return check(end)
}

/** The finding the card shows, from the facts of the job and the purse. */
export function finding(input: {
  readonly job: Job
  /** Where the money comes from; filled in where the account is known, so the judge itself needs no account. */
  readonly purse?: Purse
  readonly key: string
  readonly title?: string
  /** The run of the script that makes this one paid call. */
  readonly run?: string
}): Finding {
  const job = input.job
  const paid = cost(job)
  const big: Guard.Big = {
    ...(job.helpers === undefined
      ? {}
      : job.helpers.size === "unknown" || !Number.isFinite(job.helpers.size)
        ? { loop: true }
        : { helpers: job.helpers.size }),
    ...(job.helpers?.model === undefined ? {} : { model: job.helpers.model.id }),
    ...(job.paid === undefined
      ? {}
      : {
          makes: job.paid.makes,
          ...(job.paid.size === "unknown" || !Number.isFinite(job.paid.size) ? {} : { pieces: job.paid.size }),
          ...(job.also === undefined || job.also.length === 0
            ? {}
            : {
                also: job.also.map((one) => ({
                  makes: one.makes,
                  ...(one.size === "unknown" || !Number.isFinite(one.size) ? {} : { pieces: one.size }),
                })),
              }),
        }),
    ...(paid === undefined || (paid.usd === 0 && !paid.known)
      ? {}
      : { price: paid.usd, ...(paid.known ? {} : { atLeast: true }) }),
    ...(input.purse === undefined ? {} : purseFacts(input.purse)),
    ...(job.script === true ? { script: true } : {}),
    ...(input.run === undefined ? {} : { run: input.run }),
  }
  return find.big({
    title: input.title ?? `start a big job: ${size(job)}`,
    big,
    key: input.key,
    allows: size(job),
    ...(job.paid !== undefined && typeof job.paid.size === "number" && Number.isFinite(job.paid.size)
      ? { count: job.paid.size }
      : {}),
  })
}

/** The facts of the purse, for the card to say where the money comes from and what is left there. */
export function purseFacts(purse: Purse): Guard.Big {
  return {
    purse: purse.kind,
    ...(purse.planFirst === true ? { planFirst: true } : {}),
    ...(purse.provider === undefined ? {} : { provider: purse.provider }),
    ...(purse.left === undefined ? {} : { left: purse.left }),
    ...(purse.unit === undefined ? {} : { unit: purse.unit }),
    ...(purse.calls === undefined ? {} : { calls: purse.calls }),
  }
}

/** What the job is, in a few English words: "8 helpers and 12 pictures". */
export function size(job: Job): string {
  const count = (value: Size) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)
  const helpers = job.helpers === undefined ? undefined : count(job.helpers.size)
  return [
    job.helpers === undefined
      ? undefined
      : helpers === undefined
        ? "as many helpers as it finds"
        : `${helpers} ${helpers === 1 ? "helper" : "helpers"}`,
    ...all(job).map((one) => {
      const pieces = count(one.size)
      return pieces === undefined ? `as many ${noun(one.makes, 2)} as it finds` : `${pieces} ${noun(one.makes, pieces)}`
    }),
  ]
    .filter((part) => part !== undefined)
    .join(" and ")
}

/** The line the chat gets when the guard let a big job through without asking. */
export function says(input: { readonly job: Job; readonly price?: { usd: number; known: boolean } }): string {
  const what = size(input.job)
  const paid = input.price ?? cost(input.job)
  return [
    `Started ${what}`,
    paid === undefined || paid.usd === 0
      ? "price not known"
      : `about ${dollars(paid.usd)}${paid.known ? "" : ", or more"}`,
  ].join(", ")
}

/** Dollars in one shape: two decimals, three only under ten cents. */
export const dollars = (value: number) => `$${value.toFixed(value < 0.1 ? 3 : 2)}`

const isMany = (size: Size) =>
  size === "unknown" || (typeof size === "number" && (!Number.isFinite(size) || size >= MANY))

/** Every kind of paid piece a job makes. */
const all = (job: Job): readonly Paid[] => (job.paid === undefined ? (job.also ?? []) : [job.paid, ...(job.also ?? [])])

/** What one kind of paid piece costs, and whether every piece of it has a price. */
const spent = (paid: Paid): { usd: number; known: boolean } => {
  if (typeof paid.size !== "number") return { usd: 0, known: false }
  if (paid.usd !== undefined)
    return Number.isFinite(paid.usd) ? { usd: paid.usd, known: paid.atLeast !== true } : { usd: 0, known: false }
  if (paid.price === undefined) return { usd: 0, known: false }
  const usd = paid.size * paid.price
  return Number.isFinite(usd) ? { usd, known: true } : { usd: 0, known: false }
}

/** The kinds of paid piece, as one word, so a yes to one kind is not a yes to another. */
const kinds = (paid: readonly Paid[]) =>
  paid
    .map((one) => one.makes)
    .sort()
    .join("+")

const number = (size: Size) => (size === "unknown" ? Number.POSITIVE_INFINITY : size)

/** A count past what a number can hold is not a count anybody knows: ask instead of carrying Infinity into the card. */
const finite = (value: number): Size => (Number.isFinite(value) ? value : "unknown")

const total = (sizes: readonly Size[]) =>
  sizes.reduce<Size>((sum, size) => {
    if (sum === "unknown" || size === "unknown") return "unknown"
    return finite(sum + size)
  }, 0)

const times = (left: Size, right: Size): Size => {
  if (left === 0 || right === 0) return 0
  if (left === "unknown" || right === "unknown") return "unknown"
  return finite(left * right)
}

const single = <A>(items: readonly (A | undefined)[]) =>
  items.length > 0 && items.every((item) => item === items[0]) ? items[0] : undefined

const HELPER = /(?<![\w$.])agent(?:\.start)?\s*\(/g
/** A helper passed as a value rather than called here, as in `files.map(agent)`: the loop runs it for each file. */
const HELPER_REF = /(?<![\w$.])agent(?:\.start)?(?![\w$.(])/g
const LOOPS =
  /\b(?:for(?:\s+await)?|while)\s*\(|\.(?:map|forEach|flatMap|reduce)\s*\(|\bdo\s*\{|\bArray\s*\.\s*from(?:Async)?\s*\(/g
/** Past this many loops or sites a script is not read closely: "unknown" asks anyway, and reading it would stall. */
const SITES = 256
/** The words that open a statement, not a method: `if (x) {` is no function called `if`. */
const WORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "function",
  "return",
  "do",
  "else",
  "try",
  "finally",
  "with",
  "new",
  "typeof",
  "await",
  "yield",
  "class",
  "super",
  "import",
  "export",
])

interface Span {
  readonly from: number
  readonly to: number
}

interface FunctionSpan extends Span {
  /** Every name the script may call it by: a declaration, a variable, a property, or a function expression's own name. */
  names: readonly string[]
  /** Where each of those names stands in its own declaration, which is no use of it. */
  declared: number[]
  /** Called as a property of an object or class, so a use may follow a dot. */
  method: boolean
}

/** Every function a script writes, in the forms it may write one: a declaration, a variable, or an object or class member. */
function functions(code: string, written: string): FunctionSpan[] {
  const found: FunctionSpan[] = []
  const add = (
    match: RegExpExecArray,
    names: readonly (readonly [string, number])[],
    body: number,
    method: boolean,
  ) => {
    const called = names.filter(([name]) => name !== "" && !WORDS.has(name))
    if (called.length === 0) return
    found.push({
      names: called.map(([name]) => name),
      declared: called.map(([, at]) => at),
      method,
      ...block(code, body),
    })
  }
  const after = (match: RegExpExecArray) => close(code, (match.index ?? 0) + match[0].length - 1) + 1
  /** Where a name stands in the match's own text, from its start or its end. */
  const at = (match: RegExpExecArray, name: string, last = false) =>
    (match.index ?? 0) + (last ? match[0].lastIndexOf(name) : match[0].indexOf(name))
  /** A function after `=`, `(` or `return` is an expression, which another form below reads with its variable's name. */
  const declaration = (match: RegExpExecArray) => {
    const before = code
      .slice(0, match.index ?? 0)
      .replace(/\basync\s*$/, "")
      .trimEnd()
    return !/(?:[=:(,?[]|\b(?:return|await|yield))$/.test(before)
  }
  // function review(f) { ... }
  for (const match of code.matchAll(/\bfunction\s+([\w$]+)\s*\(/g))
    if (declaration(match)) add(match, [[match[1]!, at(match, match[1]!)]], after(match), false)
  // const review = async (f) => ...
  for (const match of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>/g))
    add(match, [[match[1]!, at(match, match[1]!)]], (match.index ?? 0) + match[0].length, false)
  // const run = async function inner(f) { ... }
  for (const match of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?function\s*(?:([\w$]+)\s*)?\(/g))
    add(
      match,
      [
        [match[1]!, at(match, match[1]!)],
        ...(match[2] === undefined ? [] : [[match[2], at(match, match[2], true)] as const]),
      ],
      after(match),
      false,
    )
  // run: async function (f) { ... } in an object
  for (const match of code.matchAll(/(?:^|[{,;\n])[ \t]*([\w$]+)\s*:\s*(?:async\s*)?function\s*(?:([\w$]+)\s*)?\(/g))
    add(
      match,
      [
        [match[1]!, at(match, match[1]!)],
        ...(match[2] === undefined ? [] : [[match[2], at(match, match[2], true)] as const]),
      ],
      after(match),
      true,
    )
  // run: async (f) => ... in an object
  for (const match of code.matchAll(/(?:^|[{,;\n])[ \t]*([\w$]+)\s*:\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>/g))
    add(match, [[match[1]!, at(match, match[1]!)]], (match.index ?? 0) + match[0].length, true)
  // run = async (f) => ... as a class field or a plain assignment
  for (const match of code.matchAll(/(?:^|[{,;\n])[ \t]*([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>/g))
    add(match, [[match[1]!, at(match, match[1]!)]], (match.index ?? 0) + match[0].length, true)
  // async run(f) { ... } in an object or class, also when it is static
  for (const match of code.matchAll(/(?:^|[{,;\n}])[ \t]*(?:static\s+)?(?:async\s+)?([\w$]+)\s*\([^()]*\)\s*\{/g))
    add(match, [[match[1]!, at(match, match[1]!, true)]], (match.index ?? 0) + match[0].length - 1, true)
  // A quoted or computed key is a string, which `code` blanks; read it from `written` where `code` shows code.
  const real = (match: RegExpExecArray) => {
    const from = match.index ?? 0
    return code[from] !== " " && code[from + match[0].length - 1] !== " "
  }
  // "run": async function (f) { ... } and "run": async (f) => ... in an object
  for (const match of written.matchAll(
    /(?:^|[{,;\n])[ \t]*["']([^"']+)["']\s*:\s*(?:async\s*)?function\s*(?:([\w$]+)\s*)?\(/g,
  ))
    if (real(match))
      add(
        match,
        [
          [match[1]!, at(match, match[1]!)],
          ...(match[2] === undefined ? [] : [[match[2], at(match, match[2], true)] as const]),
        ],
        after(match),
        true,
      )
  for (const match of written.matchAll(
    /(?:^|[{,;\n])[ \t]*["']([^"']+)["']\s*:\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>/g,
  ))
    if (real(match)) add(match, [[match[1]!, at(match, match[1]!)]], (match.index ?? 0) + match[0].length, true)
  // ["run"]: async ... in an object, and class ["run"](...) { ... }
  for (const match of written.matchAll(
    /(?:^|[{,;\n])[ \t]*\[\s*["']([^"']+)["']\s*\]\s*:\s*(?:async\s*)?function\s*(?:([\w$]+)\s*)?\(/g,
  ))
    if (real(match))
      add(
        match,
        [
          [match[1]!, at(match, match[1]!)],
          ...(match[2] === undefined ? [] : [[match[2], at(match, match[2], true)] as const]),
        ],
        after(match),
        true,
      )
  for (const match of written.matchAll(
    /(?:^|[{,;\n])[ \t]*\[\s*["']([^"']+)["']\s*\]\s*:\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>/g,
  ))
    if (real(match)) add(match, [[match[1]!, at(match, match[1]!)]], (match.index ?? 0) + match[0].length, true)
  for (const match of written.matchAll(
    /(?:^|[{,;\n}])[ \t]*(?:static\s+)?(?:async\s+)?\[\s*["']([^"']+)["']\s*\]\s*\([^()]*\)\s*\{/g,
  ))
    if (real(match))
      add(match, [[match[1]!, at(match, match[1]!, true)]], (match.index ?? 0) + match[0].length - 1, true)
  for (const match of written.matchAll(
    /(?:^|[{,;\n}])[ \t]*(?:static\s+)?(?:async\s+)?["']([^"']+)["']\s*\([^()]*\)\s*\{/g,
  ))
    if (real(match))
      add(match, [[match[1]!, at(match, match[1]!, true)]], (match.index ?? 0) + match[0].length - 1, true)
  // A function stored under an object property follows a dot when it is used: `{ review }` or `{ review: review }`.
  const stored = (name: string, where: number) => {
    for (const span of found) {
      if (!span.names.includes(name)) continue
      span.method = true
      span.declared.push(where)
    }
  }
  for (const match of code.matchAll(/(?:^|[{,;\n])[ \t]*([\w$]+)\s*(?=[,}])/g))
    stored(match[1]!, (match.index ?? 0) + match[0].lastIndexOf(match[1]!))
  for (const match of code.matchAll(/(?:^|[{,;\n])[ \t]*([\w$]+)\s*:\s*([\w$]+)\s*(?=[,}])/g)) {
    if (match[1] !== match[2]) continue
    const name = match[1]!
    const from = match.index ?? 0
    // Neither the property name nor the function it names is a call.
    stored(name, from + match[0].indexOf(name))
    stored(name, from + match[0].lastIndexOf(name))
  }
  return found
}

/** How often the script comes past a place in it: its loops, and the script's own functions as often as they are used. */
function counter(code: string, written: string) {
  const found = Array.from(code.matchAll(LOOPS))
  const declared = functions(code, written)
  // A script with more loops than this is not read closely: "unknown" asks anyway.
  if (found.length > SITES || declared.length > SITES) return () => "unknown" as const
  const loops = found.map((match) => loop(code, match.index ?? 0, match[0]))
  const inside = (span: Span, index: number) => index >= span.from && index < span.to
  const runs = handedTo(
    code,
    declared,
    found.map((match) => match.index ?? 0),
  )
  if (runs === undefined) return () => "unknown" as const
  // A chain of functions that each call the next twice is exponential; past a budget the answer is "unknown".
  let left = SITES
  const count = (index: number, value: boolean, seen: readonly string[]): Size => {
    if (left-- <= 0) return "unknown"
    // Work given to the script's own limiter runs as often as the limiter likes: it stands in no loop of its own.
    if (runs.some((span) => inside(span, index) && (value || /=>|\bfunction\b/.test(code.slice(span.from, index)))))
      return "unknown"
    const own = declared.filter((item) => inside(item, index)).sort((left, right) => right.from - left.from)[0]
    const here = loops
      .filter((item) => inside(item, index) && (own === undefined || item.from >= own.from))
      .reduce<Size>((sum, item) => times(sum, item.times), 1)
    if (own === undefined) return here
    // A function that calls itself goes on for as long as it likes.
    if (own.names.some((name) => seen.includes(name))) return "unknown"
    const uses = own.names.flatMap((name) => {
      const pattern = own.method
        ? new RegExp(`(?:\\.\\s*)?(?<![\\w$])${escape(name)}(?![\\w$])`, "g")
        : new RegExp(`(?<![\\w$.])${escape(name)}(?![\\w$])`, "g")
      return Array.from(code.matchAll(pattern), (match) => match.index ?? 0)
    })
    const distinct = Array.from(new Set(uses)).filter((use) => !own.declared.includes(use))
    const passed = (use: number) => !/^(?:\.\s*)?[\w$]+\s*\(/.test(code.slice(use, use + 200))
    return times(here, total(distinct.map((use) => count(use, passed(use), [...seen, ...own.names]))))
  }
  return (index: number, value = false) => count(index, value, [])
}

/**
 * Every argument handed to one of the script's own functions that may run it more than once: one that loops, calls
 * itself, or calls such a one. Undefined past the point where the script is read closely.
 */
function handedTo(code: string, declared: readonly FunctionSpan[], loops: readonly number[]): Span[] | undefined {
  const bodies = declared.map((item) => {
    const calls = Array.from(code.slice(item.from, item.to).matchAll(/(\.\s*)?(?<![\w$])([\w$]+)\s*\(/g))
    return { item, calls: calls.map((call) => ({ name: call[2]!, dotted: call[1] !== undefined })) }
  })
  const calls = (body: (typeof bodies)[number], target: FunctionSpan) =>
    body.calls.some((call) => (target.method || !call.dotted) && target.names.includes(call.name))
  const runners = new Set(
    bodies
      .filter((body) => calls(body, body.item) || loops.some((at) => at >= body.item.from && at < body.item.to))
      .map((body) => body.item),
  )
  // A set is walked to its end, what is added on the way included.
  for (const runner of runners) {
    for (const body of bodies) if (calls(body, runner)) runners.add(body.item)
  }
  const sites = Array.from(runners).flatMap((runner) =>
    runner.names.flatMap((name) => {
      const before = runner.method ? "(?<![\\w$])" : "(?<![\\w$.])"
      const pattern = new RegExp(`${before}${escape(name)}\\s*\\(`, "g")
      return Array.from(code.matchAll(pattern), (match) => match.index + match[0].length - 1)
    }),
  )
  if (sites.length > SITES) return undefined
  return sites.flatMap((open) => argumentsOf(code, open))
}

/** One loop: what it repeats, and how often where the script itself says so. */
function loop(code: string, start: number, head: string): Span & { readonly times: Size } {
  if (head.startsWith("do")) return { ...block(code, start + 2), times: "unknown" }
  const open = start + head.length - 1
  const end = close(code, open)
  // `Array.from({ length: 8 }, mapper)` is a loop: the mapper runs once for each of the eight.
  if (head.startsWith("Array")) {
    const args = code.slice(open + 1, end)
    const made = /^\s*\{\s*length\s*:\s*(\d+)\s*\}/.exec(args)
    if (made) return { from: open, to: end, times: finite(Number(made[1])) }
    const written = /^\s*\[/.exec(args)
    if (written) {
      const at = written[0].length - 1
      return { from: open, to: end, times: items(args.slice(at + 1, close(args, at))) }
    }
    return { from: open, to: end, times: "unknown" }
  }
  if (head.startsWith(".reduce")) return { from: open, to: end, times: "unknown" }
  if (head.startsWith(".")) return { from: open, to: end, times: list(code, code.slice(0, start)) }
  const body = block(code, end + 1)
  if (head.startsWith("while")) return { ...body, times: "unknown" }
  const said = code.slice(open + 1, end)
  const steps = /^\s*let\s+([\w$]+)\s*=\s*0\s*;\s*\1\s*<\s*(\d+)\s*;\s*(?:\1\s*\+\+|\+\+\s*\1|\1\s*\+=\s*1)\s*$/.exec(
    said,
  )
  if (steps) return { ...body, times: finite(Number(steps[2])) }
  const over = /\sof\s([\s\S]*)$/.exec(said)
  return { ...body, times: over ? list(code, over[1]!) : "unknown" }
}

/** How many things a list has that the script writes out itself: the one `text` ends with, or the name of one. */
function list(code: string, text: string): Size {
  // `files ?? []` and `files || []` guard a list without changing it; the list is the name before the fallback.
  const fallback = /^(.*?)\s*(?:\?\?|\|\|)\s*\[\s*\]\s*$/.exec(text.trimEnd())
  const written = (fallback?.[1] ?? text).trimEnd()
  const made =
    /(?:^|[^\w$.])(?:Array\.from\(\s*\{\s*length\s*:\s*(\d+)\s*,?\s*\}\s*\)|\[\s*\.\.\.(?:new\s+)?Array\(\s*(\d+)\s*\)\s*\])$/.exec(
      written,
    )
  if (made) return finite(Number(made[1] ?? made[2]))
  if (written.endsWith("]")) {
    const open = opening(written)
    // Only a list written here is the loop's list: `batches?.[0]` and `rows[0]` take an item out of another one.
    if (open === -1 || !begins(written.slice(0, open))) return "unknown"
    return items(written.slice(open + 1, -1))
  }
  const name = /(?<![\w$.])[A-Za-z_$][\w$]*$/.exec(written)?.[0]
  if (name === undefined) return "unknown"
  // The name must be the whole expression, or follow something that starts one; `files ?? other` is not `other`.
  if (!begins(written.slice(0, written.length - name.length))) return "unknown"
  const word = escape(name)
  const kept = Array.from(code.matchAll(new RegExp(`\\bconst\\s+${word}\\s*(?::[^=]*)?=\\s*\\[`, "g")))
  if (
    kept.length !== 1 ||
    parameter(code, name) ||
    new RegExp(`(?<![\\w$.])${word}\\s*(?:\\.\\s*(?:push|unshift|splice|length\\s*=)|\\[[^\\]]*\\]\\s*=[^=])`).test(
      code,
    )
  )
    return "unknown"
  const open = kept[0]!.index + kept[0]![0].length - 1
  const end = close(code, open)
  return /^\s*\./.test(code.slice(end + 1)) ? "unknown" : items(code.slice(open + 1, end))
}

/** Whether a name is a function's parameter anywhere, so a list of the same name is another list. */
function parameter(code: string, name: string): boolean {
  const word = escape(name)
  return new RegExp(
    `\\bfunction\\b[^(]*\\([^)]*\\b${word}\\b[^)]*\\)` +
      `|(?<![\\w$])(?:async\\s+)?(?!(?:if|for|while|switch|catch|with)\\b)[\\w$]+\\s*\\([^)]*\\b${word}\\b[^)]*\\)\\s*\\{` +
      `|\\([^()]*\\b${word}\\b[^()]*\\)\\s*=>` +
      `|\\b${word}\\s*=>`,
  ).test(code)
}

/** Whether text ends where an expression may begin, rather than at an index, a member or a binary operator. */
function begins(before: string) {
  const text = before.trimEnd()
  return text === "" || /(?:=>|[([{,;=]|\b(?:return|await|yield|of|in|typeof|void|new))$/.test(text)
}

/** How many entries stand between two brackets; a spread brings in as many as it likes. */
function items(text: string): Size {
  let depth = 0
  const parts = [""]
  for (const char of text) {
    if (OPENS.includes(char)) depth++
    if (CLOSES.includes(char)) depth--
    if (char === "," && depth === 0) parts.push("")
    else parts[parts.length - 1] += char
  }
  const full = parts.filter((part) => part.trim() !== "")
  return full.some((part) => part.trim().startsWith("...")) ? "unknown" : full.length
}

const OPENS = "([{"
const CLOSES = ")]}"

/** What stands behind a loop's or a function's head: a block in braces, or one expression. */
function block(code: string, after: number): Span {
  const from = after + Math.max(0, code.slice(after).search(/\S/))
  if (code[from] === "{") return { from, to: close(code, from) + 1 }
  let depth = 0
  for (let index = from; index < code.length; index++) {
    const char = code[index]!
    if (OPENS.includes(char)) depth++
    if (CLOSES.includes(char) && --depth < 0) return { from, to: index }
    if (depth === 0 && (char === ";" || char === "," || char === "\n")) return { from, to: index }
  }
  return { from, to: code.length }
}

/** The bracket that ends the one at `open`, or the end of the text. */
function close(code: string, open: number) {
  if (open === -1) return code.length
  let depth = 0
  for (let index = open; index < code.length; index++) {
    if (OPENS.includes(code[index]!)) depth++
    else if (CLOSES.includes(code[index]!) && --depth === 0) return index
  }
  return code.length
}

/** The bracket that begins the one the text ends with. */
function opening(text: string) {
  let depth = 0
  for (let index = text.length - 1; index >= 0; index--) {
    if (CLOSES.includes(text[index]!)) depth++
    else if (OPENS.includes(text[index]!) && --depth === 0) return index
  }
  return -1
}

/** The script with comments, the insides of strings and regex literals blanked out, so a call named in any is not counted. */
function plain(code: string) {
  const out = code.split("")
  const blank = (from: number, to: number) => {
    for (let index = from; index < to && index < out.length; index++) if (out[index] !== "\n") out[index] = " "
  }
  let quote = ""
  // Each open `${...}` of a template, with the brace depth it ends at: the code inside is code, and is read.
  const holes: number[] = []
  let braces = 0
  // The last code character and word outside a string or comment: a slash after a value divides, after an operator it starts a regex.
  let last = ""
  let word = ""
  for (let index = 0; index < code.length; index++) {
    const char = code[index]
    if (quote) {
      if (char === "\\") {
        blank(index, index + 2)
        index++
        continue
      }
      if (quote === "`" && char === "$" && code[index + 1] === "{") {
        holes.push(braces)
        blank(index, index + 2)
        index++
        quote = ""
        last = "("
        word = ""
        continue
      }
      if (char === quote) quote = ""
      else blank(index, index + 1)
      continue
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char
      blank(index, index + 1)
      last = char
      word = ""
      continue
    }
    if (char === "{") braces++
    else if (char === "}") {
      // The end of a template's `${...}`: the template goes on after it.
      if (holes.length > 0 && holes[holes.length - 1] === braces) {
        holes.pop()
        blank(index, index + 1)
        quote = "`"
        last = ")"
        word = ""
        continue
      }
      braces--
    }
    if (char === "/" && code[index + 1] === "/") {
      const end = code.indexOf("\n", index)
      blank(index, end === -1 ? code.length : end)
      index = end === -1 ? code.length : end
      last = ""
      word = ""
      continue
    }
    if (char === "/" && code[index + 1] === "*") {
      const end = code.indexOf("*/", index + 2)
      blank(index, end === -1 ? code.length : end + 2)
      index = end === -1 ? code.length : end + 2
      word = ""
      continue
    }
    if (char === "/" && (last === "" || "([{,;:=!&|?+-*%^~<>".includes(last) || REGEX_WORDS.has(word))) {
      const end = regex(code, index)
      if (end !== -1) {
        blank(index, end)
        index = end - 1
        last = ")"
        word = ""
        continue
      }
    }
    if (/[\w$]/.test(char)) word += char
    else if (!/\s/.test(char)) word = ""
    if (!/\s/.test(char)) last = char
  }
  return out.join("")
}

/** Words after which a slash starts a regex rather than divides. */
const REGEX_WORDS = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "delete",
  "void",
  "instanceof",
  "new",
  "do",
  "else",
  "yield",
  "await",
])

/** The end of the regex literal at `start`, flags included, or -1 when that slash divides instead. */
function regex(code: string, start: number) {
  let inClass = false
  for (let index = start + 1; index < code.length; index++) {
    const char = code[index]
    if (char === "\\") {
      index++
      continue
    }
    // A regex literal does not run past the line it starts on.
    if (char === "\n") return -1
    if (char === "[") inClass = true
    else if (char === "]") inClass = false
    else if (char === "/" && !inClass) {
      let end = index + 1
      while (/[a-z]/i.test(code[end] ?? "")) end++
      return end
    }
  }
  return -1
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
