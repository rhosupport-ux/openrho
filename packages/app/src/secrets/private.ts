/**
 * Finds the private things a message may carry that are not keys: a card number, an IBAN, a US Social Security number,
 * and the number a passport, a licence, a tax office or an ID card carries behind its label. Keys are `findSecrets`'s;
 * this module keeps no second list of them. Pure: no DOM, no store, no logging. A hit carries the value only so the
 * caller can hash it and take it out; it is never written to a log, an error or a store.
 */

import { findSecrets } from "./find"

export type PrivateKind = "card" | "iban" | "ssn" | "passport" | "licence" | "tax" | "id" | "key"

export type PrivateHit = {
  readonly kind: PrivateKind
  readonly start: number
  readonly end: number
  /** The value as written. Never shown. */
  readonly value: string
  /** The last four characters, all the card says. */
  readonly ends: string
}

/** How much of an attached text file the composer holds: the first megabyte, from the bytes already in hand. */
export const TEXT_BYTES = 1_000_000

const isDigit = (char: string) => char >= "0" && char <= "9"

const isLineBreak = (char: string) => char === "\t" || char === "\n" || char === "\r"

/** A card's groups may be separated by a space, a line break or a hyphen. */
const CARD_SEPARATOR = /[ \u00a0\u202f\u2009\t\n\r-]/

const isSeparator = (char: string) => CARD_SEPARATOR.test(char)

/** The lengths each maker issues, and the start of its numbers. */
const CARD_MAKERS: readonly { readonly test: RegExp; readonly lengths: readonly number[] }[] = [
  { test: /^4/, lengths: [13, 16, 19] },
  { test: /^(?:5[1-5]|2(?:2(?:2[1-9]|[3-9][0-9])|[3-6][0-9][0-9]|7(?:[01][0-9]|20)))/, lengths: [16] },
  { test: /^3[47]/, lengths: [15] },
  {
    test: /^6(?:011|5|4[4-9]|22(?:12[6-9]|1[3-9][0-9]|[2-8][0-9][0-9]|9[01][0-9]|92[0-5]))/,
    lengths: [16, 19],
  },
  { test: /^3(?:0[0-5]|[68])/, lengths: [14, 16, 19] },
  { test: /^35(?:2[89]|[3-8][0-9])/, lengths: [16, 19] },
  { test: /^62/, lengths: [16, 19] },
  { test: /^(?:5018|5020|5038|5893|6304|6759|676[1-3])/, lengths: [12, 13, 14, 15, 16, 17, 18, 19] },
]

/** A card number's own check digit: the sum of every other digit doubled, each over nine made one less. */
function luhn(digits: string) {
  let sum = 0
  let doubled = false

  for (let index = digits.length - 1; index >= 0; index--) {
    let value = digits.charCodeAt(index) - 48

    if (doubled) {
      value *= 2

      if (value > 9) value -= 9
    }

    sum += value
    doubled = !doubled
  }

  return sum % 10 === 0
}

/** Whether these digits are a number one of the makers issues, at a length it issues. */
function isCardNumber(digits: string) {
  if (digits.length < 12 || digits.length > 19) return false
  const maker = CARD_MAKERS.find((rule) => rule.test.test(digits))

  return !!maker && maker.lengths.includes(digits.length) && luhn(digits)
}

/** Whether a card's spaces are in the groups its maker prints: in fours, or with six in the middle as Amex does. */
function isMakerGrouping(value: string) {
  const groups = value.split(CARD_SEPARATOR).map((group) => group.length)

  if (groups.join(",") === "4,6,5" || groups.join(",") === "4,6,4") return true

  return groups.slice(0, -1).every((size) => size === 4) && (groups.at(-1) ?? 0) <= 5
}

/** How many digits run from `at` on, without a separator. */
function digitsAfter(text: string, at: number) {
  let length = 0

  while (isDigit(text[at + length] ?? "")) length++

  return length
}

/** Whether the digits at `at`, a space behind a card in its maker's groups, make it one longer number. */
function isLongerNumber(text: string, at: number, card: string) {
  const size = digitsAfter(text, at)

  if (size !== 4) return size > 4

  // No longer number is grouped as Amex does, so four digits behind one are its code.
  if (card.split(CARD_SEPARATOR)[1]?.length === 6) return false

  // Four digits that read as a month and a year are the card's expiry, unless another full group follows.
  if (!/^(?:0[1-9]|1[0-2])[2-4][0-9]$/.test(text.slice(at, at + 4))) return true

  return isSeparator(text[at + 4] ?? "") && !isLineBreak(text[at + 4]!) && digitsAfter(text, at + 5) >= 4
}

function cardHits(text: string) {
  const hits: PrivateHit[] = []

  for (let start = 0; start < text.length; start++) {
    if (!isDigit(text[start]!)) continue

    // A digit in a word, or in a longer unspaced number, is not the start of a card.
    if (start > 0 && /[0-9A-Za-z_]/.test(text[start - 1]!)) continue

    // A hyphen joins this digit to the number before it, so the card does not start here.
    if (start > 0 && text[start - 1] === "-" && isDigit(text[start - 2] ?? "")) continue

    const ends: number[] = []
    let digits = ""
    let index = start

    // Read one number, up to the longest card, with a single space or hyphen between its digits.
    while (index < text.length && digits.length < 19) {
      const char = text[index]!

      if (isDigit(char)) {
        digits += char
        index++
        ends[digits.length] = index
        continue
      }

      if (!isSeparator(char) || !isDigit(text[index + 1] ?? "")) break
      index++
    }

    // The longest valid card in this number, so a 19-digit card is not cut down to its 16-digit prefix.
    for (let length = Math.min(19, digits.length); length >= 12; length--) {
      if (!ends[length] || !isCardNumber(digits.slice(0, length))) continue
      const end = ends[length]!
      const value = text.slice(start, end)
      const next = text[end] ?? ""

      // A letter or digit against the end makes it part of a longer word or number.
      if (/[0-9A-Za-z_]/.test(next)) continue

      // A digit beyond a separator may be one longer number. A full group on the same line is part of it; a short
      // group is an expiry or a code. A line break or a tab separates two numbers, as a table row does.
      if (isSeparator(next) && isDigit(text[end + 1] ?? "")) {
        const unspaced = !CARD_SEPARATOR.test(value)

        if (!unspaced && !isMakerGrouping(value)) continue

        if (!unspaced && !isLineBreak(next) && isLongerNumber(text, end + 1, value)) continue
      }

      hits.push({ kind: "card", start, end, value, ends: digits.slice(length - 4, length) })
      break
    }
  }

  return hits
}

/** The lengths of the countries' IBANs; the registry's own, for the countries people send money to. */
const IBAN_LENGTHS = new Map<string, number>([
  ["AD", 24],
  ["AE", 23],
  ["AL", 28],
  ["AT", 20],
  ["AZ", 28],
  ["BA", 20],
  ["BE", 16],
  ["BG", 22],
  ["BH", 22],
  ["BR", 29],
  ["BY", 28],
  ["CH", 21],
  ["CR", 22],
  ["CY", 28],
  ["CZ", 24],
  ["DE", 22],
  ["DK", 18],
  ["DO", 28],
  ["EE", 20],
  ["EG", 29],
  ["ES", 24],
  ["FI", 18],
  ["FO", 18],
  ["FR", 27],
  ["GB", 22],
  ["GE", 22],
  ["GI", 23],
  ["GL", 18],
  ["GR", 27],
  ["GT", 28],
  ["HR", 21],
  ["HU", 28],
  ["IE", 22],
  ["IL", 23],
  ["IQ", 23],
  ["IS", 26],
  ["IT", 27],
  ["JO", 30],
  ["KW", 30],
  ["KZ", 20],
  ["LB", 28],
  ["LC", 32],
  ["LI", 21],
  ["LT", 20],
  ["LU", 20],
  ["LV", 21],
  ["LY", 25],
  ["MC", 27],
  ["MD", 24],
  ["ME", 22],
  ["MK", 19],
  ["MR", 27],
  ["MT", 31],
  ["MU", 30],
  ["NL", 18],
  ["NO", 15],
  ["PK", 24],
  ["PL", 28],
  ["PS", 29],
  ["PT", 25],
  ["QA", 29],
  ["RO", 24],
  ["RS", 22],
  ["SA", 24],
  ["SC", 31],
  ["SE", 24],
  ["SI", 19],
  ["SK", 24],
  ["SM", 27],
  ["ST", 25],
  ["SV", 28],
  ["TL", 23],
  ["TN", 24],
  ["TR", 26],
  ["UA", 29],
  ["VA", 22],
  ["VG", 24],
  ["XK", 20],
])

/** The length of a country's IBAN, or nothing when the registry has none for it. */
const ibanLength = (country: string) => IBAN_LENGTHS.get(country)

const IBAN_START = /(?<![A-Za-z0-9])[A-Za-z]{2}[0-9]{2}/g

/** Whether the country, the length and the check digits all agree. */
function isIban(value: string) {
  const text = value.replace(/ /g, "").toUpperCase()

  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(text) || text.length !== ibanLength(text.slice(0, 2))) return false
  // The first four characters move to the end, letters become 10 to 35, and the whole divides by 97 with one over.
  const moved = text.slice(4) + text.slice(0, 4)
  let rest = 0

  for (const char of moved) {
    const code = char >= "A" ? String(char.charCodeAt(0) - 55) : char

    for (const digit of code) rest = (rest * 10 + Number(digit)) % 97
  }

  return rest === 1
}

/** Reads the IBAN's characters from its country code on, one space between them at most. */
function readIban(text: string, at: number, length: number) {
  let value = ""
  let index = at

  while (value.replace(/ /g, "").length < length && index < text.length) {
    const char = text[index]!

    if (char === " ") {
      if (value.endsWith(" ")) return undefined
      value += char
      index++
      continue
    }

    if (!/[A-Za-z0-9]/.test(char)) return undefined
    value += char
    index++
  }

  if (value.replace(/ /g, "").length !== length) return undefined

  if (/[A-Za-z0-9]/.test(text[index] ?? "")) return undefined

  return isIban(value) ? value : undefined
}

function ibanHits(text: string) {
  const hits: PrivateHit[] = []

  for (const match of text.matchAll(IBAN_START)) {
    const start = match.index ?? 0
    const length = ibanLength(match[0].slice(0, 2).toUpperCase())

    if (!length) continue

    const value = readIban(text, start, length)

    if (!value) continue
    hits.push({
      kind: "iban",
      start,
      end: start + value.length,
      value,
      ends: value.replace(/ /g, "").slice(-4).toUpperCase(),
    })
  }

  return hits
}

/** A Social Security number only with its separators, in the ranges the Social Security Administration never issues. */
const ssnRun = /(?<![0-9A-Za-z])([0-9]{3})([- ])([0-9]{2})\2([0-9]{4})(?![0-9A-Za-z])/g

function ssnHits(text: string) {
  const hits: PrivateHit[] = []

  for (const match of text.matchAll(ssnRun)) {
    const area = match[1]!
    const group = match[3]!
    const serial = match[4]!

    if (area === "000" || area === "666" || area[0] === "9" || group === "00" || serial === "0000") continue
    hits.push({
      kind: "ssn",
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      value: match[0],
      ends: serial,
    })
  }

  return hits
}

/** A number only counts with its label right in front: `passport number: ...`, `tax ID ...`, `ID number ...`. */
const LABELLED: readonly { readonly kind: PrivateKind; readonly pattern: RegExp }[] = [
  {
    kind: "passport",
    pattern:
      /\bpassport(?:\s{1,16}(?:no\.?|number|#))?\s{0,16}[:#]?\s{0,16}(?:is\s{1,16})?([A-Za-z0-9][A-Za-z0-9-]{4,13})(?![A-Za-z0-9-])/dgi,
  },
  {
    kind: "licence",
    pattern:
      /\b(?:(?:driver['\u2019]?s?|driving)\s{1,16}licen[cs]e(?:\s{1,16}(?:no\.?|number|#))?|licen[cs]e\s{1,16}(?:no\.?|number|#)|licen[cs]e\s{0,16}[:#])\s{0,16}[:#]?\s{0,16}(?:is\s{1,16})?([A-Za-z0-9][A-Za-z0-9-]{3,17})(?![A-Za-z0-9-])/dgi,
  },
  {
    kind: "tax",
    pattern:
      /\b(?:tax\s{1,16}(?:id|number|no\.?)|tin\s{1,16}(?:number|no\.?|#)|tin\s{0,16}[:#]|vat\s{1,16}(?:id|number|no\.?)|vat\s{0,16}[:#]|eori\s{1,16}(?:number|no\.?)|eori\s{0,16}[:#])\s{0,16}[:#]?\s{0,16}(?:is\s{1,16})?([A-Za-z0-9][A-Za-z0-9-]{3,19})(?![A-Za-z0-9-])/dgi,
  },
  {
    kind: "id",
    pattern:
      /\b(?:id\s{1,16}(?:card\s{1,16})?(?:number|no\.?|#)|id(?:entity)?\s{1,16}card\s{0,16}[:#]|id\s{0,16}[:#]|identity\s{1,16}(?:card\s{1,16})?(?:number|no\.?|#)|national\s{1,16}id(?:\s{1,16}(?:number|no\.?|#))?)\s{0,16}[:#]?\s{0,16}(?:is\s{1,16})?([A-Za-z0-9][A-Za-z0-9-]{3,19})(?![A-Za-z0-9-])/dgi,
  },
]

/** Values a page writes where a number would go; a real one is never all crosses. */
const placeholderish = /x{4,}|\*{2,}|\.{3}|EXAMPLE|PLACEHOLDER|REDACTED|CHANGEME/i

/** A label that is only one ordinary word: "licence:", "id:", "vat:". */
const BARE_LABEL = /^(?:licen[cs]e|id|vat)\s{0,16}[:#]/i

/** A person's word right in front of such a label, on its line: "card id:", "national ID:". */
const PERSON_WORD = /\b(?:card|national|identity|driver['\u2019]?s?|driving)[^\S\t\n\r]{1,16}$/i

/** `scan` is `text` with its line ends made into spaces, at the same places. */
function labelledHits(scan: string, text: string) {
  const hits: PrivateHit[] = []

  for (const rule of LABELLED) {
    for (const match of scan.matchAll(rule.pattern)) {
      const value = match[1]

      if (!value || !/[0-9]/.test(value) || placeholderish.test(value) || /[<>]/.test(value)) continue

      // "License: Apache-2.0" and a log's "id: 1000001" are no numbers of a person: a label that is one ordinary word
      // needs a person's word beside it, and a long number.
      if (BARE_LABEL.test(match[0])) {
        const at = match.index ?? 0

        if (value.replace(/[^0-9]/g, "").length < 5 || !PERSON_WORD.test(text.slice(Math.max(0, at - 32), at))) continue
      }

      const start = match.indices?.[1]?.[0] ?? (match.index ?? 0) + match[0].lastIndexOf(value)

      hits.push({ kind: rule.kind, start, end: start + value.length, value, ends: value.slice(-4).toUpperCase() })
    }
  }

  return hits
}

/**
 * The spaces a copied number may carry between its groups: a page's non-breaking spaces, a spreadsheet's tabs and a
 * statement's line breaks. Each is one code unit, so the offsets still name the same places in the text as written.
 */
const COPIED_SPACES = /[\u00a0\u202f\u2009\t\n\r]/g

/** Only a page's own spaces, for what reads line by line. */
const PAGE_SPACES = /[\u00a0\u202f\u2009]/g

/**
 * Every place in `text` that holds a card number, an IBAN, a Social Security number, a labelled ID number or a key,
 * left to right and never overlapping. A key that is also a labelled value is offered once.
 */
export function findPrivate(text: string): PrivateHit[] {
  const scan = text.replace(COPIED_SPACES, " ")
  // Cards read the text as written: a line break or a tab separates two numbers, and a space does not.
  const hits = [...cardHits(text), ...ibanHits(scan), ...ssnHits(scan), ...labelledHits(scan, text)]

  // Keys read the lines as written: a key's name stands at the start of its line.
  for (const hit of findSecrets(text.replace(PAGE_SPACES, " ")))
    hits.push({ kind: "key", start: hit.start, end: hit.end, value: hit.value, ends: "" })
  hits.sort((a, b) => a.start - b.start || b.end - a.end)

  const kept: PrivateHit[] = []

  for (const hit of hits) {
    const previous = kept.at(-1)

    if (previous && hit.start < previous.end) continue
    kept.push(hit)
  }

  return kept
}

// The engine's own list of key files (`GuardPlace.KEY` in `packages/core/src/guard/place.ts`), which the app may
// not import, without the machine folders a chat never attaches: `.env.example` and `id_rsa.pub` are examples,
// not keys.
const KEY_FILE =
  /(?:^|[\\/])(?:\.env(?:\.(?!example|sample|template|dist)[\w.-]+)?|\.netrc|_netrc|\.pgpass|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?!\.pub)[\w.-]*|[^\\/]+\.(?:pem|p12|pfx|jks|keystore|kdbx|ppk)|credentials\.json|service-account[\w.-]*\.json|auth\.json|key4\.db|logins\.json|wallet\.dat)$/i

/** Whether a file's name says it holds keys, so it counts as private by its name alone. */
export function nameSaysKeys(name: string) {
  return KEY_FILE.test(name)
}

const TEXT_SUFFIXES = new Set([
  "txt",
  "text",
  "md",
  "markdown",
  "json",
  "jsonc",
  "json5",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "csv",
  "tsv",
  "log",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "mts",
  "cts",
  "tsx",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "c",
  "h",
  "cc",
  "cpp",
  "hpp",
  "cs",
  "php",
  "sh",
  "bash",
  "zsh",
  "fish",
  "ps1",
  "sql",
  "graphql",
  "gql",
  "vue",
  "svelte",
  "lock",
  "gitignore",
  "dockerignore",
  "editorconfig",
  "properties",
])

/** Whether an attachment is text the composer can read, rather than a picture or a PDF it must not claim to know. */
export function isTextAttachment(name: string, mime: string) {
  if (mime === "text/plain" || mime.startsWith("text/")) return true
  const dot = name.lastIndexOf(".")

  return dot >= 0 && TEXT_SUFFIXES.has(name.slice(dot + 1).toLowerCase())
}

// The first megabyte of each attached text file, from the bytes the composer already had in hand, and whether that
// was the whole file. Never written anywhere, and gone with the window.
const held = new Map<string, { readonly text: string; readonly complete: boolean }>()

/** Keeps the first megabyte of a text file; `complete` says the whole file was read, not only that first part. */
export function rememberText(path: string, text: string, complete = text.length <= TEXT_BYTES) {
  if (!held.has(path) && held.size >= 24) {
    const oldest = held.keys().next()

    if (!oldest.done) held.delete(oldest.value)
  }

  held.set(path, { text: text.slice(0, TEXT_BYTES), complete: complete && text.length <= TEXT_BYTES })
}

/**
 * Reads the first megabyte of a text file from the bytes already in hand, and keeps it. A file that cannot be read
 * leaves nothing behind, so the card says it was not read.
 */
export async function rememberFile(path: string, file: File) {
  held.delete(path)

  try {
    const text = decode(await file.slice(0, TEXT_BYTES).arrayBuffer())

    // Words with a zero between the letters are an encoding nobody named: held, but not said to be read.
    rememberText(path, text, file.size <= TEXT_BYTES && !text.includes("\0"))
  } catch {
    held.delete(path)
  }
}

/** Notepad's "Unicode" and PowerShell's `>` write UTF-16, which the file says with its first two bytes. */
function decode(buffer: ArrayBuffer) {
  const [first, second] = new Uint8Array(buffer)

  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(buffer)

  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(buffer)

  return new TextDecoder().decode(buffer)
}

/** The text the composer holds for an attached file, or nothing when it holds none. */
export function heldText(path: string) {
  return held.get(path)?.text
}

/** Whether the composer holds all of a file's text; nothing when it holds none, false when only its first megabyte. */
export function heldWhole(path: string) {
  return held.get(path)?.complete
}
