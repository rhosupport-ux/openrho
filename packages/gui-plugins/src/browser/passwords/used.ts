// The saved passwords that were taken out of the safe since the app started. They are struck out of everything an agent
// gets from any tab: a site can put one into an address, a page or an answer after the sign-in is over.
import { create, variants, type Redactor } from "@openrho/util/secret-redact"
import { gunzipSync, gzipSync } from "node:zlib"

/** Every passkey's answer carries the browser's own words about it, and they always start like this. */
const PASSKEY = Buffer.from('{"type":"webauthn.').toString("base64")

/** A shorter one stands in too many ordinary words to be struck out; a request that carries it is still not kept. */
export const SHORTEST = 6

/** A number below this many digits stands in too many ordinary numbers to be struck out of text and addresses. */
const DIGITS = 8

/** What a site calls the field a password stands in. */
const FIELD = /pass|pwd|kennwort|contrase|senha|wachtwoord|parol|secret|\bpin\b/i

const MAX_UNPACKED = 256 * 1024 * 1024

/** A short password as a whole field of a form, of JSON or of a form in parts. */
const whole = (body: string, form: string) => [`=${form}&`, `"${form}"`, `\n${form}\r\n`].some((field) => `${body}&`.includes(field))

/** Undefined for a file that only calls itself packed: nobody else unpacks it either. */
function unpack(data: Uint8Array) {
  try {
    return gunzipSync(data, { maxOutputLength: MAX_UNPACKED })
  } catch (error) {
    if (!(error instanceof RangeError)) return undefined
    throw new Error("This file is too large unpacked to take saved passwords out of it, so it was not handed over. Make a smaller capture.", { cause: error })
  }
}

/** Letters alone: a password that may as well be an ordinary word. */
const word = (value: string) => /^\p{L}*$/u.test(value)

/** Digits alone: a password that may as well be an order number. */
const number = (value: string) => /^\d+$/.test(value)

/** A value worth striking out wherever it appears: long enough, and no short number that stands in ordinary numbers. */
const hideable = (value: string) => value.length >= SHORTEST && (!number(value) || value.length >= DIGITS)

const decoded = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

export type UsedPasswords = ReturnType<typeof createUsedPasswords>

export function createUsedPasswords() {
  const values = new Set<string>()
  // Name and password together, as a browser sends them to a site that asks with its own window.
  const pairs = new Set<string>()
  let forms: readonly string[] = []
  // The ways the password is written in a field of an address, as long as it is one worth hiding there.
  let needles: readonly string[] = []
  let redactor: Redactor = create({})

  const text = (value: string) => redactor.text(value)

  /** The password itself where no field names it: a word or a number there may be an ordinary part of an address. */
  const bare = (value: string) => values.has(value) && hideable(value) && !word(value) && !number(value)

  /** A field of an address that holds the password: a word or a number only where the field says it is one. */
  const named = (name: string, value: string) => values.has(value) && (FIELD.test(name) || (hideable(value) && !word(value) && !number(value)))

  /** The same length, so a file keeps its shape. */
  const bytes = (data: Uint8Array) => {
    const copy = Buffer.from(data)

    for (const form of forms) {
      if (!hideable(form)) continue
      const needle = Buffer.from(form)

      for (let at = copy.indexOf(needle); at !== -1; at = copy.indexOf(needle, at + needle.length)) copy.fill("*", at, at + needle.length)
    }

    return new Uint8Array(copy)
  }

  return {
    add(value: string, username = "") {
      const pair = Buffer.from(`${username}:${value}`).toString("base64")

      if (!value || (values.has(value) && pairs.has(pair))) return
      values.add(value)
      pairs.add(pair)
      forms = [...[...values].flatMap((one) => variants(one, 1)), ...pairs]
      needles = forms.filter((one) => hideable(one) && !word(one) && !number(one))
      const sealed = [...values, ...pairs].filter(hideable)
      redactor = create({}, sealed.map((one) => ({ name: "PASSWORD", value: one })))
    },
    /** Whether a request with this body signs in: it holds a password that was used, or a passkey's answer. */
    carries: (body: string) => body.includes(PASSKEY) || forms.some((form) => (form.length < SHORTEST ? whole(body, form) : body.includes(form))),
    /**
     * Whether an address signs in, as one a form sent by GET leaves behind: a field of it is the password. One of
     * letters alone may as well be a word somebody looks for, and one of digits an order number, unless the field says.
     */
    addressed(url: string) {
      if (!values.size || !url.includes("?")) return false

      return [...(URL.parse(url)?.searchParams ?? [])].some(([name, value]) => named(name, value))
    },
    text,
    /**
     * An address without the password in it, that still opens: the field that holds it goes, and so does a path from
     * the part on that is one. The person's own address field and the saved tabs show it too.
     */
    address(url: string) {
      if (!values.size) return url
      const [, start = "", path = "", query = "", hash = ""] = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?(#.*)?$/is.exec(url) ?? ["", "", url]
      // Before the @ stand a name and a password.
      const site = start.replace(/\/\/[^@]*@/, "//")
      const parts = path.split("/")
      const secret = parts.findIndex((part) => bare(decoded(part)))

      const fields = query.slice(1).split("&").filter((field) => {
        const at = field.indexOf("=")
        const name = at === -1 ? field : field.slice(0, at)
        const value = at === -1 ? "" : decoded(field.slice(at + 1).replaceAll("+", " "))

        return !named(name, value) && !needles.some((needle) => field.includes(needle))
      })

      const rest = fields.join("&")

      return `${site}${secret === -1 ? path : `${parts.slice(0, secret).join("/")}/`}${rest ? `?${rest}` : ""}${text(hash) === hash ? hash : ""}`
    },
    value: <T>(value: T): T => redactor.value(value),
    file(data: Uint8Array, mime: string) {
      if (!redactor.active) return data

      if (mime !== "application/gzip") return bytes(data)
      const unpacked = unpack(data)

      return unpacked ? new Uint8Array(gzipSync(bytes(unpacked))) : data
    },
    /** What a picture must not show: every way the page may write it, in its text and in its source. */
    visible: () => [...values].filter(hideable).flatMap((one) => variants(one, SHORTEST)),
  }
}
