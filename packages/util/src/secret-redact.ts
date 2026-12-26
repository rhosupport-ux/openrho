const MIN_SECRET_LENGTH = 6

export interface Redactor {
  readonly active: boolean
  readonly maxNeedleLength: number
  readonly text: (input: string) => string
  /**
   * Scrubs `body` using `prefix` and `suffix` context so secrets straddling chunk boundaries
   * are still redacted. When `emitLeading` is false (streaming/paginated reads), a secret that
   * began inside `prefix` was already redacted in the preceding chunk so its tail in `body` is
   * stripped; when true (tail-only windows), its tail is replaced with `[REDACTED:<NAME>]`.
   */
  readonly window: (
    prefix: string,
    body: string,
    suffix: string,
    options?: { readonly emitLeading?: boolean },
  ) => string
  readonly value: <T>(input: T) => T
}

const noop: Redactor = {
  active: false,
  maxNeedleLength: 0,
  text: (input) => input,
  window: (_prefix, body) => body,
  value: (input) => input,
}

export function create(
  secrets: Readonly<Record<string, string>>,
  retired: ReadonlyArray<{ readonly name: string; readonly value: string }> = [],
): Redactor {
  const needles = new Map<string, string>()

  const register = (name: string, raw: string) => {
    const replacement = `[REDACTED:${name}]`
    for (const candidate of variants(raw)) {
      if (candidate.length < MIN_SECRET_LENGTH) continue
      if (!needles.has(candidate)) needles.set(candidate, replacement)
    }
  }

  Object.entries(secrets).forEach(([name, raw]) => register(name, raw))
  retired.forEach((entry) => register(entry.name, entry.value))

  if (needles.size === 0) return noop

  // Match longest needles first so a longer secret wins over any shorter substring.
  const ordered = Array.from(needles.keys()).toSorted((a, b) => b.length - a.length)
  const maxNeedleLength = ordered[0]?.length ?? 0
  const pattern = new RegExp(ordered.map(escapeRegExp).join("|"), "g")

  const text = (input: string) => {
    if (input.length < MIN_SECRET_LENGTH) return input
    return input.replace(pattern, (match) => needles.get(match) ?? "[REDACTED]")
  }

  const walk = (input: unknown, seen: WeakSet<object>): unknown => {
    if (typeof input === "string") return text(input)
    if (typeof input !== "object" || input === null) return input
    if (seen.has(input)) return input

    if (Array.isArray(input)) {
      seen.add(input)
      let changed = false
      const next = input.map((item) => {
        const scrubbed = walk(item, seen)
        if (scrubbed !== item) changed = true
        return scrubbed
      })
      return changed ? next : input
    }

    if (!isPlainObject(input)) return input
    seen.add(input)
    let changed = false
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(input)) {
      const scrubbedKey = text(key)
      const scrubbedItem = walk(item, seen)
      if (scrubbedKey !== key || scrubbedItem !== item) changed = true
      next[scrubbedKey] = scrubbedItem
    }
    return changed ? next : input
  }

  const window: Redactor["window"] = (prefix, body, suffix, options) => {
    if (body.length === 0) return body
    const full = `${prefix}${body}${suffix}`
    if (full.length < MIN_SECRET_LENGTH) return body
    const bodyStart = prefix.length
    const bodyEnd = bodyStart + body.length
    const emitLeading = options?.emitLeading ?? true
    const matcher = new RegExp(pattern.source, "g")
    let out = ""
    let cursor = bodyStart

    for (let match = matcher.exec(full); match !== null; match = matcher.exec(full)) {
      const start = match.index
      const end = start + match[0].length
      if (end <= bodyStart) continue
      if (start >= bodyEnd) break
      const clampedStart = Math.max(start, cursor)
      const clampedEnd = Math.min(end, bodyEnd)
      if (clampedStart > cursor) out += full.slice(cursor, clampedStart)
      if (start >= bodyStart || emitLeading) {
        out += needles.get(match[0]) ?? "[REDACTED]"
      }
      cursor = Math.max(cursor, clampedEnd)
    }

    if (cursor < bodyEnd) out += full.slice(cursor, bodyEnd)
    return out
  }

  return {
    active: true,
    maxNeedleLength,
    text,
    window,
    value: <T>(input: T): T => walk(input, new WeakSet()) as T,
  }
}

/** The ways a value may be written: itself, base64, inside JSON, in an address, in a form and in a page's source. */
export function variants(raw: string, shortest = MIN_SECRET_LENGTH): string[] {
  const result = new Set<string>()
  const add = (candidate: string) => {
    if (candidate.length >= shortest) result.add(candidate)
  }

  add(raw)
  const trimmed = raw.trim()
  if (trimmed !== raw) add(trimmed)

  add(Buffer.from(raw, "utf8").toString("base64"))
  add(Buffer.from(raw, "utf8").toString("base64url"))
  // Common `echo "$KEY" | base64` form appends a trailing newline before encoding.
  add(Buffer.from(`${raw}\n`, "utf8").toString("base64"))

  const jsonEscaped = JSON.stringify(raw).slice(1, -1)
  if (jsonEscaped !== raw) add(jsonEscaped)

  // A form writes more characters as %XX than an address does, and a space as +.
  for (const encoded of [encodeURIComponent(raw), new URLSearchParams([["", raw]]).toString().slice(1)]) {
    if (encoded === raw) continue
    add(encoded)
    const lowerHex = encoded.replace(/%[0-9A-F]{2}/g, (seq) => seq.toLowerCase())
    if (lowerHex !== encoded) add(lowerHex)
    // An address inside another one, as a redirect carries it.
    add(encodeURIComponent(encoded))
  }

  // A page may write a space as a non-breaking one, and any of these as a named, decimal or hexadecimal entity: what it
  // serves is one of the latter, and what it renders is the first. The same goes for the other characters below.
  const spelled = (space: string, amp: string, less: string, more: string, double: string, single: string) =>
    raw
      .replaceAll("&", amp)
      .replaceAll("<", less)
      .replaceAll(">", more)
      .replaceAll(" ", space)
      .replaceAll('"', double)
      .replaceAll("'", single)

  add(spelled("\u00a0", "&", "<", ">", '"', "'"))
  add(spelled("&nbsp;", "&amp;", "&lt;", "&gt;", "&quot;", "&#39;"))
  add(spelled(" ", "&#38;", "&#60;", "&#62;", "&#34;", "&#39;"))
  add(spelled(" ", "&#x26;", "&#x3c;", "&#x3e;", "&#x22;", "&#x27;"))
  add(spelled("&#160;", "&#38;", "&#60;", "&#62;", "&#34;", "&#39;"))
  add(spelled("&#xa0;", "&#x26;", "&#x3c;", "&#x3e;", "&#x22;", "&#x27;"))

  const source = raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  // Each template engine has its own way with quotation marks.
  for (const double of ['"', "&quot;", "&#34;"])
    for (const single of ["'", "&#39;", "&#039;", "&#x27;", "&apos;"]) add(source.replaceAll('"', double).replaceAll("'", single))
  add(
    source
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;")
      .replaceAll("/", "&#x2F;")
      .replaceAll("`", "&#x60;")
      .replaceAll("=", "&#x3D;"),
  )

  return Array.from(result)
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
