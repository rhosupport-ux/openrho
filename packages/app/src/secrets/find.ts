/**
 * Finds keys and secrets in text, so the message box can cover them and keep only a name: by the shape a maker gives
 * its keys, or by the label in front (`DB_PASSWORD=...`). Pure: no DOM, no store, no logging. A hit carries the value
 * only so the caller can hand it to the key store.
 */

export type SecretHit = {
  /** Index of the first character of the value. */
  readonly start: number
  /** Index after the last character of the value. */
  readonly end: number
  /** The value as written. The caller stores it and never keeps it anywhere else. */
  readonly value: string
  /** The environment variable name to store it under, such as `OPENAI_API_KEY`. */
  readonly name: string
}

type MakerRule = {
  readonly name: string
  readonly pattern: RegExp
  /** A shape that needs one more check, such as a private key block that must carry a body. */
  readonly accept?: (value: string) => boolean
}

// Longest and most specific first, so a generic `sk-` never claims an Anthropic or OpenRouter key.
const makers: readonly MakerRule[] = [
  {
    name: "PRIVATE_KEY",
    // The block, not the header alone: a header in prose is not a key.
    // Its body is base64, with line breaks that a JSON file writes as `\\n`: no body reaches over a second header.
    pattern:
      /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY(?: BLOCK)?-----(?:[A-Za-z0-9+/=\s]|\\[nr])*-----END (?:[A-Z0-9]+ )?PRIVATE KEY(?: BLOCK)?-----/g,
    accept: (value) => {
      const body = value.replace(/-----(?:BEGIN|END)[^-]+-----/g, "").replace(/\s+|\\[nr]/g, "")

      // A real block is base64; a documentation example is short, or says it is one.
      return body.length >= 100 && !/EXAMPLE|PLACEHOLDER|REDACTED/i.test(body) && /^[A-Za-z0-9+/=]+$/.test(body)
    },
  },
  { name: "OPENROUTER_API_KEY", pattern: /\bsk-or-v1-[0-9a-f]{64}/g },
  { name: "ANTHROPIC_API_KEY", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  {
    name: "OPENAI_API_KEY",
    pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/g,
  },
  // The classic key carries the `T3BlbkFJ` marker; a bare `sk-` is only a key when it is long enough to be one.
  { name: "OPENAI_API_KEY", pattern: /\bsk-[A-Za-z0-9]{20,}T3BlbkFJ[A-Za-z0-9]{20,}/g },
  // Many makers hand out a plain `sk-`, so it gets no maker's name.
  { name: "API_KEY", pattern: /\bsk-[A-Za-z0-9]{32,}/g },
  { name: "GOOGLE_API_KEY", pattern: /\bAIza[0-9A-Za-z_-]{35}/g },
  { name: "GITHUB_TOKEN", pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { name: "GITHUB_TOKEN", pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}/g },
  { name: "STRIPE_SECRET_KEY", pattern: /\b[rs]k_live_[0-9A-Za-z]{24,}/g },
  { name: "STRIPE_SECRET_KEY", pattern: /\b[rs]k_test_[0-9A-Za-z]{24,}/g },
  { name: "STRIPE_WEBHOOK_SECRET", pattern: /\bwhsec_[0-9A-Za-z]{24,}/g },
  { name: "AWS_ACCESS_KEY_ID", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}/g },
  { name: "SLACK_TOKEN", pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}/g, accept: (value) => /\d/.test(value) },
  { name: "XAI_API_KEY", pattern: /\bxai-[A-Za-z0-9]{20,}/g },
  { name: "HF_TOKEN", pattern: /\bhf_[A-Za-z0-9]{30,}/g },
  { name: "NPM_TOKEN", pattern: /\bnpm_[A-Za-z0-9]{36,}/g },
  // ElevenLabs keys are `sk_` and 48 hex characters; the underscore keeps them clear of every `sk-` shape above.
  { name: "ELEVENLABS_API_KEY", pattern: /\bsk_[0-9a-f]{48,}/g },
  { name: "GOOGLE_API_KEY", pattern: /\bAQ\.[A-Za-z0-9_-]{40,}/g },
  { name: "GROQ_API_KEY", pattern: /\bgsk_[A-Za-z0-9]{40,}/g },
  { name: "PERPLEXITY_API_KEY", pattern: /\bpplx-[A-Za-z0-9]{32,}/g },
  { name: "REPLICATE_API_TOKEN", pattern: /\br8_[A-Za-z0-9]{32,}/g },
  { name: "NVIDIA_API_KEY", pattern: /\bnvapi-[A-Za-z0-9_-]{40,}/g },
  { name: "CEREBRAS_API_KEY", pattern: /\bcsk-[a-z0-9]{40,}/g },
  { name: "TAVILY_API_KEY", pattern: /\btvly-[A-Za-z0-9-]{24,}/g },
  { name: "GITLAB_TOKEN", pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: "SENDGRID_API_KEY", pattern: /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,}/g },
  { name: "DIGITALOCEAN_TOKEN", pattern: /\bdo[opr]_v1_[0-9a-f]{64}/g },
  { name: "PYPI_TOKEN", pattern: /\bpypi-AgE[A-Za-z0-9_-]{40,}/g },
  { name: "SHOPIFY_TOKEN", pattern: /\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}/g },
  { name: "SUPABASE_SECRET_KEY", pattern: /\bsb(?:p|_secret)_[A-Za-z0-9_-]{30,}/g },
  { name: "TELEGRAM_BOT_TOKEN", pattern: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}/g },
  { name: "SLACK_TOKEN", pattern: /\bxapp-\d-[A-Za-z0-9-]{20,}/g },
  { name: "SLACK_WEBHOOK_URL", pattern: /\bhttps:\/\/hooks\.slack\.com\/services\/T\w{6,}\/B\w{6,}\/\w{20,}/g },
  // A whole signed token where a request puts one. Alone it may be a public one, and two parts are an example.
  { name: "ACCESS_TOKEN", pattern: /(?<=\bBearer\s{1,4})eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{20,}/g },
  // An address with a password in it. The ones a guide writes for your own computer are no secret.
  {
    name: "DATABASE_URL",
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/"'`]*:[^\s@/"'`]{6,}@[^\s"'`<>]+/g,
    accept: (value) =>
      !/@(?:localhost|127\.|0\.0\.0\.0|\[::1|db[:/]|postgres[:/]|redis[:/]|mysql[:/])/.test(value) &&
      !/:(?:password|passw?d?|postgres|secret|example|user|root|admin|\$[\w{].*|\[.*|\{.*|%.*)@/i.test(value),
  },
]

// Labels that say no more than "this is a key", where the maker's own name says more.
const anyName = new Set([
  "KEY",
  "TOKEN",
  "SECRET",
  "API_KEY",
  "APIKEY",
  "API_TOKEN",
  "ACCESS_TOKEN",
  "AUTH_TOKEN",
  "PASSWORD",
])

// `OPENAI_API_KEY=...`, `"api_key": "..."`, `github_token: ...` and their kind. The value is the last group, and `d`
// gives its place even when a closing quote follows it. Not behind `?` or `&`: a link has to stay whole to work.
const assignment = /(?<![A-Za-z0-9_.?&-])([A-Za-z_][A-Za-z0-9_.-]{0,60})["']?\s*[:=]\s*(["'`]?)([^\s"'`]{8,})\2/dg

// The same in a command, where the label stands behind something of the command's own. Looked for on their own, so that
// what `assignment` finds inside a flag (`--env=DB_PASSWORD=...`) stays found. `sentence`: a bare word after a space
// may belong to the sentence ("the --password authentication"), not to the flag.
const labelled: readonly { readonly pattern: RegExp; readonly sentence?: boolean }[] = [
  // `--password=...`, `--password ...`, `-Password "..."`: what comes next is its value, unless that is a flag too.
  {
    pattern:
      /(?<![^\s"'`(])--?(?<label>[A-Za-z][\w.-]{0,60})(?:=|[^\S\n]+(?!-))(?<quote>["'`]?)(?<value>[^\s"'`]{8,})\k<quote>/dg,
    sentence: true,
  },
  // `Server=db;Password=...;`: one long value with a password in the middle of it.
  {
    pattern: /;[^\S\n]*(?<label>[A-Za-z][\w-]{0,60})=(?<quote>["'`]?)(?<value>[^\s"'`;]{8,})\k<quote>(?=;|["'`\s]|$)/dg,
  },
  // `$env:PASSWORD = "..."`
  { pattern: /\$env:(?<label>[A-Za-z_]\w{0,60})[^\S\n]*=[^\S\n]*(?<quote>["'`]?)(?<value>[^\s"'`]{8,})\k<quote>/dgi },
  // `setx PASSWORD "..."`, `setx /M PASSWORD "..."`
  {
    pattern:
      /(?<![\w.-])setx(?:\.exe)?[^\S\n]+(?:\/m[^\S\n]+)?["']?(?<label>[A-Za-z_]\w{0,60})["']?[^\S\n]+(?<quote>["'`]?)(?<value>[^\s"'`]{8,})\k<quote>/dgi,
  },
]

// Where the place alone says that it is a password. `-p` is a port or a folder for most programs, so only these count;
// a command may go on behind `\` on the next line, but a window stops at the next command's `&&`, `;` or `|` outside quotes.
// `address`: the value ends at `@`, so its punctuation is the password's; every other value is a shell token.
const placed: readonly { readonly pattern: RegExp; readonly address?: boolean }[] = [
  // `https://name:password@host`: only the password is covered, the address stays readable.
  {
    pattern: /\b[a-z][a-z\d+.-]{1,20}:\/\/[^\s:@/"'`<>]*:(?<value>[^\s@/"'`<>]{6,})@(?=[\w[])/dgi,
    address: true,
  },
  // `mysql -pabc`: with a space behind it, it is the name of a database.
  {
    pattern:
      /(?<![\w.-])(?:mysql(?:dump|admin|import)?|mariadb(?:-dump|-admin)?)(?:\.exe)?(?=\s)(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'|\\\n|(?!&&)[^\n;|"']){0,300}?\s-p(?!assword|rotocol)(?<quote>["'`]?)(?<value>[^\s"'`]{6,})\k<quote>/dg,
  },
  {
    pattern:
      /(?<![\w.-])(?:(?:docker|podman|buildah|skopeo|helm|crane|oc|az)(?:\.exe)?\s(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'|\\\n|(?!&&)[^\n;|"']){0,100}?\blogin|sshpass(?:\.exe)?|mongo(?:sh|dump|restore|import|export)?(?:\.exe)?)(?=\s)(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'|\\\n|(?!&&)[^\n;|"']){0,300}?\s-p(?:\s+|=)?(?<quote>["'`]?)(?<value>[^\s"'`]{6,})\k<quote>/dg,
  },
  {
    pattern:
      /(?<![\w.-])redis-cli(?:\.exe)?(?=\s)(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'|\\\n|(?!&&)[^\n;|"']){0,300}?\s-a\s+(?<quote>["'`]?)(?<value>[^\s"'`]{6,})\k<quote>/dg,
  },
  {
    pattern:
      /(?<![\w.-])curl(?:\.exe)?(?=\s)(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'|\\\n|(?!&&)[^\n;|"']){0,300}?\s(?:-u|-U|--user|--proxy-user)(?:\s+|=)?["']?[^\s:"'`]+:(?<quote>["'`]?)(?<value>[^\s"'`]{6,})\k<quote>/dg,
  },
]

// What a guide writes where the password goes.
const example =
  /^(?:(?:your|my|the|some)?[_.-]?(?:db|user|root|admin)?[_.-]?(?:pass(?:word|wd|phrase|code)?|pwd|secret|token|key)|postgres|example|username|string|value|[$%{[(].*)\d?$/i

// The label's last word says that the value itself is the secret: `PAY_KEY`, not `KEY_PREFIX` or `AUTH_DOMAIN`.
const keyName =
  /(?:^|[_.\s-]|API|AUTH|ACCESS|PRIVATE|SECRET|CLIENT)(?:KEY|TOKEN|SECRET|PASSW(?:OR)?D|PASSPHRASE|PWD|CREDENTIALS?)(?:_?\d+)?$/

// `PGPASSWORD` and `DB_PASS` too: nothing has to stand between the words, but PASS alone may be a boarding pass.
const passName = /(?:SECRET|PASSW(?:OR)?D|PASSPHRASE|PWD|[A-Z\d]_PASS)(?:_?\d+)?$/

// Meant to stand in a page everybody can read, or an example.
const openName =
  /(?:^|[_.-])(?:PUBLIC|PUBLISHABLE|EXAMPLE|SAMPLE|PLACEHOLDER|DUMMY|MOCK|FAKE|SEC[_.-]WEB_?SOCKET)(?:[_.-]|$)/

// A field name, not a secret: `sort-key`, `primary_key`. Its value names a field or a row, not a key.
const fieldName = /(?:^|[_.-])(?:SORT|PRIMARY|FOREIGN|PARTITION|GROUP|MAP)[_.-]KEY(?:_?\d+)?$/

/** Without the punctuation of the sentence or the list it stands in. */
function bare(value: string) {
  let end = value.length

  while (end > 0 && ",;.)]}:".includes(value[end - 1] ?? "")) end--

  return value.slice(0, end)
}

/** Quoted, it is what stands between the quotes, whatever its last sign is. */
const between = (text: string, start: number, end: number) =>
  /["'`]/.test(text[start - 1] ?? "") && text[start - 1] === text[end]

// Values a documentation page writes where a key would go. A real key is random and never spells these.
const placeholder = /x{4,}|\*{3}|\.{3}|[<>]|EXAMPLE|PLACEHOLDER|REDACTED|CHANGEME/i

const labelWords = (label: string) => label.replace(/([a-z\d])([A-Z])/g, "$1_$2").toUpperCase()

/** Whether a label such as `OPENAI_API_KEY` or `apiKey` says its value is a secret. */
export function labelSaysSecret(label: string) {
  const words = labelWords(label)

  return !openName.test(words) && !fieldName.test(words) && (keyName.test(words) || passName.test(words))
}

/**
 * Whether a value under such a label is something a maker issued or a person made up, and not a word, a path or a
 * piece of a program. `line`: it stands as `NAME=value` the way a settings file writes it. `quoted`: as a string.
 * `flag`: the value of a command's flag, where a short key of any secret label counts, but a call or a member of an
 * object does not.
 */
function issued(label: string, value: string, line: boolean, quoted: boolean, flag = false) {
  if (looksLikePlaceholder(value)) return false
  const pass = passName.test(labelWords(label))

  // A call, a member of an object, a template. A password in quotes may hold any sign.
  if (!line && (quoted && pass ? /[{}]|^[\w$.]+\(.*\)$/ : /[(){}[\]]/).test(value)) return false

  // `base64url`, `sha256`: how a secret is written or used, not one.
  if (/^(?:base|sha|md|aes|hmac|utf|[hrep]s)-?\d+[a-z-]*$/i.test(value)) return false
  const runs = value.match(/[A-Za-z\d]+/g) ?? []
  const random = runs.filter((run) => /\d/.test(run) && /[A-Za-z]/.test(run)).reduce((sum, run) => sum + run.length, 0)

  // The name of a type or a variable (`Uint8Array`) has a digit here and there; a key has many. A password may carry
  // a single digit (`sunshine1`), so this check does not judge a password flag.
  const digits = value.match(/\d/g)?.length ?? 0
  const member = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(value)

  if (
    !line &&
    (!flag || !pass) &&
    !quoted &&
    digits <= value.length / 8 &&
    (member || (value.length < 24 && /^[A-Za-z_$][\w$]*$/.test(value)))
  )
    return false

  if (!line && member && random < 16) return false

  // Base64 may hold a slash; a path has short plain parts between them. A password may hold any sign.
  if (!pass && value.includes("/") && (value.length < 32 || random < value.length / 2 || /\.\w{1,4}$/.test(value)))
    return false

  if (value.length >= 16 && random >= 12) return true
  const mixed = /\d/.test(value) && /[A-Za-z]/.test(value)

  if (line || flag) return mixed ? value.length >= 8 : pass && value.length >= 12

  // A made-up one may be letters alone, as on a line.
  if (quoted && pass && value.length >= 12) return true

  return pass && mixed && value.length >= 8 && !/^[a-z]+(?:[A-Z][a-z]*\d*)+$/.test(value)
}

/** The environment variable name a label suggests: `openai.api-key` becomes `OPENAI_API_KEY`. */
export function secretName(label: string) {
  const name = labelWords(label)
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")

  if (!name) return "SECRET"

  return /^[0-9]/.test(name) ? `_${name}` : name
}

/** Whether a value is a placeholder, a path or prose rather than something a maker issued. */
export function looksLikePlaceholder(value: string) {
  const lower = value.toLowerCase()

  if (value.length < 8) return true

  if (placeholder.test(value)) return true

  if (/^(?:x+|\*+|-+|_+|\.+)$/i.test(value)) return true

  if (/^(?:\$|%|\{\{)/.test(value)) return true

  if (/^(?:your|example|sample|placeholder|dummy|fake|mock|changeme|redacted|todo|none|null|undefined)\b/.test(lower))
    return true

  if (/^(?:~|\.{1,2})?\//.test(value) || value.includes("\\")) return true

  if (lower.includes("://")) return true

  if (lower.startsWith("data:")) return true

  if (!/[A-Za-z]/.test(value)) return true

  if (/(.)\1{7,}/.test(value)) return true

  return false
}

/** `NAME=value` in capitals with nothing before it on its line: a settings file, not a program. */
function settingsLine(text: string, match: RegExpExecArray, label: string) {
  // Only a little of the line: one that never ends would be read again for every label in it.
  const before = text.slice(Math.max(0, match.index - 40), match.index)

  return (
    (match.index <= 40 || before.includes("\n")) &&
    /^\s*(?:export\s+|set\s+|\$env:)?$/i.test(before.slice(before.lastIndexOf("\n") + 1)) &&
    /^[A-Z][A-Z\d_]*$/.test(label) &&
    text[match.index + label.length] === "="
  )
}

/** The maker whose whole shape a placed value has, where the flag in front hides the boundary its pattern needs. */
function makerName(value: string) {
  for (const rule of makers) {
    if (!value.match(rule.pattern)?.includes(value)) continue

    if (rule.accept && !rule.accept(value)) continue

    return rule.name
  }

  return undefined
}

/**
 * Every place in `text` that holds a key or a secret, left to right and never overlapping. A labelled assignment wins
 * over the shape inside it, so `OPENAI_API_KEY=sk-...` is offered once, under the name the person already used.
 */
export function findSecrets(text: string): SecretHit[] {
  const hits: SecretHit[] = []

  for (const match of text.matchAll(assignment)) {
    const label = match[1] ?? ""
    const raw = match[3] ?? ""

    if (!labelSaysSecret(label)) continue
    const start = match.indices?.[3]?.[0] ?? (match.index ?? 0) + match[0].lastIndexOf(raw)
    const line = settingsLine(text, match, label)

    // `PASSWORD=...)` alone on its line in a settings file is all password too.
    const whole =
      line &&
      passName.test(labelWords(label)) &&
      /^[^\S\n]*(?:\n|$)/.test(text.slice(start + raw.length, start + raw.length + 40))

    const value = match[2] || whole ? raw : bare(raw)

    if (!value || !issued(label, value, line, !!match[2])) continue

    hits.push({ start, end: start + value.length, value, name: secretName(label) })
  }

  for (const { pattern, sentence } of labelled) {
    for (const match of text.matchAll(pattern)) {
      const { label = "", quote, value: raw = "" } = match.groups ?? {}
      const start = match.indices?.groups?.value?.[0]

      if (start === undefined || !labelSaysSecret(label)) continue
      const value = quote ? raw : bare(raw)

      // "the --password authentication" is a sentence: a bare word after a space is no password, unless it is long
      // enough to be a passphrase and the flag stands in a command rather than behind an article.
      if (sentence && !quote && text[start - 1] !== "=") {
        const at = match.index ?? start
        const before = text.slice(Math.max(0, at - 40), at)
        const talked = /(?:^|[^\S\n])(?:the|a|an|this|that|these|those|its|our|your|their)[^\S\n]+$/i.test(before)

        if (
          !(/\d/.test(value) && /[A-Za-z]/.test(value)) &&
          (talked || value.length < 12 || !/^[A-Za-z]+$/.test(value))
        )
          continue
      }

      // What stands there is text, never a piece of a program. `--sort-key=created_at` is still no secret.
      if (!issued(label, value, false, !!quote, true)) continue

      hits.push({ start, end: start + value.length, value, name: secretName(label) })
    }
  }

  for (const { pattern, address } of placed) {
    for (const match of text.matchAll(pattern)) {
      const { quote, value: raw = "" } = match.groups ?? {}
      const start = match.indices?.groups?.value?.[0]

      if (start === undefined) continue
      const value = address || quote ? raw : bare(raw)

      if (!value || placeholder.test(value) || example.test(value)) continue

      // "docker login with -p instead" is a sentence: a short bare word after a space is no password.
      if (!quote && /\s/.test(text[start - 1] ?? "") && /^[A-Za-z]+$/.test(value) && value.length < 12) continue

      hits.push({ start, end: start + value.length, value, name: makerName(value) ?? "PASSWORD" })
    }
  }

  for (const rule of makers) {
    for (const match of text.matchAll(rule.pattern)) {
      const start = match.index ?? 0
      const value = between(text, start, start + match[0].length) ? match[0] : bare(match[0])

      if (placeholder.test(value)) continue

      if (rule.accept && !rule.accept(value)) continue

      hits.push({ start, end: start + value.length, value, name: rule.name })
    }
  }

  hits.sort((a, b) => a.start - b.start || b.end - a.end)

  const kept: SecretHit[] = []

  for (const hit of hits) {
    const previous = kept.at(-1)

    if (previous && hit.start < previous.end) {
      if (hit.start === previous.start && anyName.has(previous.name))
        kept[kept.length - 1] = { ...previous, name: hit.name }
      continue
    }

    kept.push(hit)
  }

  return kept
}

/** Whether `text` holds anything the composer should cover. */
export function hasSecret(text: string) {
  return findSecrets(text).length > 0
}
