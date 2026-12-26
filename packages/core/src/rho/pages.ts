import { createHash } from "node:crypto"
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { CloudRefusal } from "./account"
import { cloudBase, type Fetch } from "./device"

/** The cloud refuses a page over this size (5 MB), and so does this computer before it sends one. */
export const MAX_PAGE_BYTES = 5 * 1024 * 1024

/** A page the account shared: the cloud's row, without its contents. */
export type Page = {
  id: string
  url: string
  title: string
  sizeBytes: number
  createdAt: string
  updatedAt: string
  /** We took it down after a report: its link opens nothing, and it cannot be shared again. */
  takenDown?: boolean
}

/** A shared page with what this computer knows about the file behind it. */
export type SharedPage = Page & {
  /** The file as this computer's app named it, when the page was shared from here. */
  path?: string
  /** The file's bytes are not the ones that were shared. */
  changed?: boolean
}

/** Why a page was not shared, in words the app chooses. */
export type PageReason =
  | "413"
  | "409"
  | "422"
  | "pictures"
  | "takenDown"
  | "blocked"
  | "room"
  | "slow"
  | "503"
  | "offline"
  | "failed"
  | "unread"
  | "notHtml"
  | "imports"

export type ShareAnswer = {
  page: SharedPage | null
  reason?: PageReason
  /** Files the page names that did not come along: whoever opens the link does not see them. */
  missing?: readonly string[]
}

/** The cloud could not be reached at all, so whether it did anything is unknown. */
export class PageOffline extends Error {
  constructor() {
    super("The cloud could not be reached")
  }
}

/** A page id as the cloud names it: no slash, no "..", short enough to put in a URL. */
const PAGE_ID = /^(?!.*\.\.)[\w.:-]{1,256}$/u

const isHttps = (value: string): boolean => {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && !url.username && !url.password
  } catch {
    return false
  }
}

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** The cloud's {page} answer, checked before anything of it is shown. */
function pageFrom(value: unknown): Page {
  const row = recordOf(value).page
  if (!row || typeof row !== "object") throw new Error("Invalid page response")
  const item = row as Record<string, unknown>
  if (typeof item.id !== "string" || !PAGE_ID.test(item.id)) throw new Error("Invalid page response")
  if (typeof item.url !== "string" || !isHttps(item.url)) throw new Error("The page's link is not https")
  const url = new URL(item.url)
  return {
    id: item.id,
    url: url.href,
    title: typeof item.title === "string" ? item.title : "",
    sizeBytes:
      typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0 ? item.sizeBytes : 0,
    createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    ...(item.takenDown === true ? { takenDown: true } : {}),
  }
}

/**
 * One call to the cloud with the account session. `request()` in account.ts only reads and creates, and a page needs
 * PUT and DELETE too, so this is the same shape with the method named by the caller. No redirect is followed: the
 * session must only ever reach the cloud it was issued by.
 */
async function ask(
  cloud: string,
  session: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  send: Fetch,
  body?: unknown,
): Promise<Response> {
  const base = cloudBase(cloud)
  let response: Response
  try {
    response = await send(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${session}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      // Every word and picture of a page is checked before the link is made: a long page takes its time.
      signal: AbortSignal.timeout(body === undefined ? 15_000 : 180_000),
    })
  } catch (error) {
    // A redirect is a misconfigured cloud, not a computer with no internet; it stays a plain failure. Node keeps the
    // reason in the cause, Bun in the message itself.
    const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : ""
    const cause = error instanceof Error ? (error.cause as { message?: unknown } | undefined)?.message : undefined
    const redirect =
      error instanceof Error && /redirect/iu.test(`${error.message} ${typeof cause === "string" ? cause : ""}`)
    if (error instanceof TypeError && !redirect) throw new PageOffline()
    if (name === "TimeoutError" || name === "AbortError") throw new CloudRefusal(503, "timeout")
    throw error
  }
  if (!response.ok) {
    const answer: unknown = await response.json().catch(() => undefined)
    const error = recordOf(answer).error
    throw new CloudRefusal(response.status, error === undefined ? undefined : String(error))
  }
  return response
}

/** Share a page, or put a new version behind the same id. The link is only returned when it is https. */
export async function pageShare(
  cloud: string,
  session: string,
  input: { id?: string; title: string; html: string },
  send: Fetch = fetch,
): Promise<Page> {
  if (typeof input.html !== "string") throw new Error("A page must be text")
  if (new TextEncoder().encode(input.html).byteLength > MAX_PAGE_BYTES) throw new Error("The page is too big to share")
  const response = await ask(
    cloud,
    session,
    input.id ? "PUT" : "POST",
    input.id ? `/v1/pages/${encodeURIComponent(input.id)}` : "/v1/pages",
    send,
    { title: input.title, html: input.html },
  ).catch((error: unknown) => {
    // Before the pages route is live a new page's POST answers 404: that is "sharing is off", not a link that failed.
    // A 404 on a PUT means the remembered page is gone, and the caller answers it with a new one.
    if (!input.id && error instanceof CloudRefusal && error.status === 404)
      throw new CloudRefusal(503, "pages_unavailable")
    throw error
  })
  return pageFrom(await response.json())
}

/** The cloud's list: every row it sent, and the pages among them this app can read. */
async function pagesListed(cloud: string, session: string, send: Fetch): Promise<{ rows: unknown[]; pages: Page[] }> {
  const response = await ask(cloud, session, "GET", "/v1/pages", send)
  const rows = recordOf(await response.json()).pages
  if (!Array.isArray(rows)) throw new Error("Invalid page list response")
  const pages = rows.flatMap((row) => {
    try {
      return [pageFrom({ page: row })]
    } catch {
      return []
    }
  })
  return { rows, pages }
}

/** The account's shared pages. A row that cannot be read, or whose link is not https, is left out. */
export async function pagesShared(cloud: string, session: string, send: Fetch = fetch): Promise<Page[]> {
  return (await pagesListed(cloud, session, send)).pages
}

/**
 * Take a page back. Only the cloud's own yes confirms it: a 404 can also be a missing route, and then the link may still
 * work. So after a 404 the account's own list decides: a page that is not in it any more is gone.
 */
export async function pageTakeBack(cloud: string, session: string, id: string, send: Fetch = fetch): Promise<boolean> {
  if (!id) return false
  try {
    const response = await send(`${cloudBase(cloud)}/v1/pages/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${session}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
    if (response.status !== 404) return response.ok
    const { rows } = await pagesListed(cloud, session, send)
    return !rows.some((row) => recordOf(row).id === id)
  } catch {
    return false
  }
}

/** A file beside the page, as `inlinePage` reads it. The test reader and the real one share this shape. */
export type PageRead = (path: string) => Uint8Array | undefined | Promise<Uint8Array | undefined>

const decoder = new TextDecoder("utf-8", { fatal: false })
const textOf = (bytes: Uint8Array): string => decoder.decode(bytes).replace(/^\uFEFF/, "")

type Tag = {
  /** In small letters; an end tag begins with a slash. */
  name: string
  start: number
  /** Behind the ">" of the tag itself. */
  open: number
  /** What a script or a style holds, up to its end tag. */
  body?: string
  end: number
}

/** These hold text, never tags, up to their own end tag. */
const TEXT_ONLY = new Set(["script", "style", "title", "textarea"])

/**
 * Every tag of a page, read once from front to back as a browser does: nothing inside a comment, a script or a style is
 * a tag, and a quote mark counts only where a value begins. A page that breaks off ends there. One walk, because a
 * pattern that searches to the end of the file from every open tag makes a broken page stop the whole engine.
 */
function* tagsOf(html: string): Generator<Tag> {
  const word = /\/?[a-zA-Z][^\s/>]*/y
  let at = 0
  while ((at = html.indexOf("<", at)) >= 0) {
    const start = at
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 2)
      if (end < 0) return
      at = end + 3
      continue
    }
    word.lastIndex = start + 1
    const found = word.exec(html)
    at = start + 1
    if (!found) continue
    const name = found[0].toLowerCase()
    const open = tagEnd(html, word.lastIndex)
    if (open < 0) return
    at = open
    if (!TEXT_ONLY.has(name) || (html[open - 2] === "/" && name !== "script" && name !== "style")) {
      yield { name, start, open, end: open }
      continue
    }
    const closing = new RegExp(`</${name}(?=[\\s/>])`, "gi")
    closing.lastIndex = open
    const close = closing.exec(html)
    const last = close ? html.indexOf(">", closing.lastIndex) : -1
    if (!close || last < 0) return
    at = last + 1
    yield { name, start, open, body: html.slice(open, close.index), end: at }
  }
}

/** Behind the ">" that ends the tag, or -1 when the page breaks off inside it. */
function tagEnd(html: string, from: number): number {
  let value = false
  for (let at = from; at < html.length; at++) {
    const sign = html[at]!
    if (sign === ">") return at + 1
    if (value && (sign === '"' || sign === "'")) {
      at = html.indexOf(sign, at + 1)
      if (at < 0) return -1
      value = false
    } else if (sign === "=") value = true
    else if (sign.trim()) value = false
  }
  return -1
}

/** What the page names beside it and does not get, and whether a file stands there at all. */
export type Beside = { missing: (name: string) => void; stands?: (path: string) => boolean }

/** A name on this computer: no other address, no place inside the page, nothing the page carries in itself. */
function localName(raw: string): string | undefined {
  const value = raw.trim()
  if (/^(?:\/\/|[a-z][a-z0-9+.-]+:)/i.test(value)) return
  return value.replace(/[?#][\s\S]*$/, "").trim() || undefined
}

/** Where a tag names one file. */
const FILE_IN: Record<string, readonly string[]> = {
  img: ["src"],
  image: ["href", "xlink:href"],
  video: ["src", "poster"],
  audio: ["src"],
  source: ["src"],
  track: ["src"],
  iframe: ["src"],
  embed: ["src"],
  object: ["data"],
  input: ["src"],
  script: ["src"],
  use: ["href", "xlink:href"],
  a: ["href"],
  area: ["href"],
}

/** The ones that become part of the page: a picture is a picture wherever it is named. */
const PICTURE_IN = new Set(["img src", "image href", "image xlink:href", "video poster", "input src", "link href"])

const LINKED_FILE = new Set(["stylesheet", "icon", "apple-touch-icon"])

/**
 * Put the files beside a page into it, so the shared page is one file. Only a path that stays inside the page's own
 * folder is read: no "..", encoded or not, no absolute path, no scheme (which also stops a drive letter and `file:`),
 * and no `//host`. A path that fails any check is left in the page as it was, and `beside` hears its name: the person
 * sees the page whole on this computer, and would not know that the link opens it with a hole.
 */
export async function inlinePage(html: string, read: PageRead, beside?: Beside): Promise<string> {
  if (typeof html !== "string") return ""
  const tags = [...tagsOf(html)]
  // A base address changes what every relative path means, so nothing beside this page can be trusted to be its
  // neighbour. Without an address (`<base target="_blank">`), or with this very folder's, it changes none.
  const base = tags
    .filter((tag) => tag.name === "base")
    .map((tag) => attribute(html.slice(tag.start, tag.open), "href"))
    .find((href) => href !== undefined)
  if (base !== undefined && !["", ".", "./"].includes(base.trim())) {
    // Paths under another address come from there; under a folder of this computer they open nothing from the link.
    if (!/^\s*(?:\/\/|[a-z][a-z0-9+.-]+:)/i.test(decodeEntities(base)))
      await inlinePage(html.replace(/<base\b/gi, "<basis"), () => undefined, beside)
    return html
  }
  const left = (raw: string) => {
    const name = localName(raw)
    if (name) beside?.missing(name)
  }
  const pageEnd = tags.findLast((tag) => tag.name === "/body")?.start ?? html.length
  let out = ""
  let last = 0
  const after: string[] = []
  // A deferred script runs once the page is parsed: at the end of the body it still does, now that it is inline.
  const finish = (to: number) => {
    if (last <= pageEnd && pageEnd <= to) {
      out += html.slice(last, pageEnd) + after.join("")
      last = pageEnd
    }
    out += html.slice(last, to)
  }
  for (const tag of tags) {
    // What a title or a text field holds is words, no attributes of its tag.
    const end = tag.name === "script" || tag.name === "style" ? tag.end : tag.open
    const source = html.slice(tag.start, end)
    const next =
      tag.name === "script"
        ? await inlineScript(source, html.slice(tag.start, tag.open), tag.body ?? "", read, left, beside)
        : { html: await inlineTag(tag, source, read, left), after: false }
    if (next.html === source && !next.after) continue
    finish(tag.start)
    // Behind the body's end it already stands where a deferred script runs.
    if (next.after && tag.start < pageEnd) after.push(next.html)
    else out += next.html
    last = end
  }
  finish(html.length)
  return out
}

async function inlineTag(tag: Tag, source: string, read: PageRead, left: (raw: string) => void): Promise<string> {
  if (tag.name === "style") {
    const open = tag.open - tag.start
    const body = tag.body ?? ""
    const css = await inlineCss(body, "", read, left)
    return css === body ? source : source.slice(0, open) + escapeStyle(css) + source.slice(open + body.length)
  }
  let now = source
  const names = tag.name === "link" ? ["href"] : (FILE_IN[tag.name] ?? [])
  if (tag.name === "link") {
    const rel = (attribute(source, "rel") ?? "").toLowerCase().split(/\s+/)
    if (!rel.some((word) => LINKED_FILE.has(word))) return source
    if (rel.includes("stylesheet")) return inlineStylesheet(source, read, left)
  }
  for (const name of names) {
    const raw = attribute(source, name)
    if (raw === undefined) continue
    const value = decodeEntities(raw)
    const ref = PICTURE_IN.has(`${tag.name} ${name}`) ? pageRef(value) : undefined
    const bytes = ref && (await read(ref))
    const uri = ref && bytes && dataUri(ref, bytes)
    if (!uri) {
      // A page without its small icon has no hole in it.
      if (tag.name !== "link") left(value)
      continue
    }
    // A srcset would win over the one file we put in; beside the page it could only fail in the sandbox.
    now = setAttribute(stripAttribute(now, "srcset"), name, uri)
  }
  if (tag.name === "img" && attribute(source, "src") === undefined)
    left(decodeEntities(attribute(source, "srcset") ?? "").split(/[\s,]/)[0] ?? "")
  // A <picture>'s <source> would win over the one picture put in the <img>; beside the page it could only fail.
  if (tag.name === "source") now = stripAttribute(now, "srcset")
  const style = attribute(source, "style")
  if (style === undefined) return now
  const css = decodeEntities(style)
  const inlined = await inlineCss(css, "", read, left)
  return inlined === css ? now : setAttribute(now, "style", inlined)
}

async function inlineStylesheet(tag: string, read: PageRead, left: (raw: string) => void): Promise<string> {
  const href = decodeEntities(attribute(tag, "href") ?? "")
  const ref = pageRef(href)
  const bytes = ref && (await read(ref))
  if (!ref || !bytes) {
    left(href)
    return tag
  }
  const css = await inlineCss(textOf(bytes), ref, read, left)
  const media = attribute(tag, "media")
  return `<style${media === undefined ? "" : ` media="${escapeAttribute(decodeEntities(media))}"`}>${escapeStyle(css)}</style>`
}

/** A file's name as a script writes it. */
const SCRIPT_NAME = /(["'`])([^"'`\s\\<>]{1,200}\.[a-z][a-z0-9]{1,4})\1/gi

async function inlineScript(
  source: string,
  open: string,
  body: string,
  read: PageRead,
  left: (raw: string) => void,
  beside?: Beside,
): Promise<{ html: string; after: boolean }> {
  const attrs = open.replace(/^<script/i, "").replace(/>$/, "")
  const src = attribute(attrs, "src")
  const ref = src === undefined ? undefined : pageRef(decodeEntities(src))
  const bytes = ref && (await read(ref))
  if (src !== undefined && !bytes) {
    left(decodeEntities(src))
    return { html: source, after: false }
  }
  const code = bytes ? textOf(bytes) : body
  // What a script loads later is only a word in it, so it counts when a file of that name stands beside the page.
  for (const match of code.matchAll(SCRIPT_NAME)) {
    const name = pageName(match[2]!)
    if (name && beside?.stands?.(name)) left(match[2]!)
  }
  if (!bytes) return { html: source, after: false }
  // An inline script runs where it stands, so defer and async cannot be kept on it.
  const after = hasAttribute(attrs, "defer") || hasAttribute(attrs, "async")
  const kept = stripAttribute(stripAttribute(stripAttribute(attrs, "src"), "defer"), "async")
  return { html: `<script${kept}>${escapeScript(code)}</script>`, after }
}

/**
 * An import of a file that stands beside the page: `import x from "./b.js"`, `import("./b.js")`, `export … from`, and
 * the same without blanks, as a build tool writes it: `import{a}from"./b.js"`.
 */
const MODULE_IMPORT = /\b(?:import\s*\(?|(?:import|export)\b[^"'`;()]*\bfrom)\s*["'](?:\.{1,2}\/|\/)/

/**
 * A module script that imports a file beside it cannot be put into one page: the import would open nothing from the
 * link. Such a page is refused rather than shared broken.
 */
function importsBeside(html: string): boolean {
  for (const tag of tagsOf(html)) {
    if (tag.name !== "script") continue
    const open = html.slice(tag.start, tag.open)
    if ((attribute(open, "type") ?? "").trim().toLowerCase() !== "module") continue
    if (attribute(open, "src") !== undefined) continue
    if (MODULE_IMPORT.test(tag.body ?? "")) return true
  }
  return false
}

// What may run on without an end is bounded: else a broken style is searched to its end from every start.
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]{1,1024}))\s*\)/gi
// A comment comes first, so that a rule somebody switched off is passed over whole; one never closed goes to the end.
const CSS_IMPORT =
  /\/\*(?:[\s\S]*?\*\/|[\s\S]*$)|@import\s*(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]{1,1024}))\s*\)|"([^"]*)"|'([^']*)')\s*([^;{}]{0,1024})(?:;|$)/gi
const CSS_IMAGE_SET = /image-set\(([^;{}]{0,1024})/gi
/** `layer` or `layer(name)` in front of an import's media query. */
const CSS_LAYER = /^layer(?:\(\s*([\w.-]+)\s*\)|(?![\w(-]))\s*/i

/**
 * A style with its files in it. A local stylesheet an @import names comes in where the rule stands, under the same layer
 * and media query; its own paths are told from its own folder, so it is not looked through again from this one.
 */
async function inlineCss(
  css: string,
  cssPath: string,
  read: PageRead,
  left: (raw: string) => void,
  chain: readonly string[] = [],
): Promise<string> {
  let out = ""
  let last = 0
  for (const match of css.matchAll(CSS_IMPORT)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? ""
    const ref = cssRef(cssPath, raw)
    const said = (match[6] ?? "").trim()
    if (match[0].startsWith("/*")) continue
    // A chain that comes back to itself would never end.
    if (ref && chain.includes(ref)) continue
    const layer = CSS_LAYER.exec(said)
    const condition = said.slice(layer?.[0].length ?? 0)
    // A supports condition has no plain media form here. What stands in url() is looked at once more by `inlineUrls`.
    if (!ref || /^(?:layer|supports)\b/i.test(condition)) {
      if (match[4] ?? match[5]) left(raw)
      continue
    }
    const bytes = await read(ref)
    if (!bytes) {
      left(raw)
      continue
    }
    const sheet = await inlineCss(textOf(bytes), ref, read, left, [...chain, ref])
    const inner = layer ? `@layer ${layer[1] ?? ""}{${sheet}}` : sheet
    out += await inlineUrls(css.slice(last, match.index), cssPath, read, left)
    out += condition ? `@media ${condition}{${inner}}` : inner
    last = match.index + match[0].length
  }
  return out + (await inlineUrls(css.slice(last), cssPath, read, left))
}

async function inlineUrls(css: string, cssPath: string, read: PageRead, left: (raw: string) => void): Promise<string> {
  // image-set() may name its files as bare words, which no url() below finds.
  for (const set of css.matchAll(CSS_IMAGE_SET))
    for (const word of set[1]!.replace(/(?:url|type)\([^)]*\)/gi, "").matchAll(/"([^"]*)"|'([^']*)'/g))
      left(word[1] ?? word[2] ?? "")
  let out = ""
  let last = 0
  for (const match of css.matchAll(CSS_URL)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? ""
    const ref = cssRef(cssPath, raw)
    const bytes = ref && (await read(ref))
    const uri = ref && bytes && dataUri(ref, bytes)
    if (!uri) {
      left(raw)
      continue
    }
    out += css.slice(last, match.index) + `url("${uri}")`
    last = match.index + match[0].length
  }
  return out + css.slice(last)
}

/** Where an attribute stands in a tag (or in just its attributes), and its value without the quotes. */
function attributeAt(tag: string, name: string) {
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|((?:(?!\/>$)[^\s"'=<>`])+)))?/g
  pattern.lastIndex = /^<\s*[a-zA-Z][\w:-]*/.exec(tag)?.[0].length ?? 0
  for (const match of tag.matchAll(pattern)) {
    if (match[1].toLowerCase() !== name.toLowerCase()) continue
    const end = match.index + match[0].trimEnd().length
    return { start: match.index, end, value: match[2] ?? match[3] ?? match[4] ?? "" }
  }
  return undefined
}

/** An attribute's value; `undefined` when it is absent. */
const attribute = (tag: string, name: string) => attributeAt(tag, name)?.value

function setAttribute(tag: string, name: string, value: string): string {
  const said = `${name}="${escapeAttribute(value)}"`
  const at = attributeAt(tag, name)
  if (at) return tag.slice(0, at.start) + said + tag.slice(at.end)
  return tag.replace(/\s*\/?>$/, (end) => ` ${said}${end}`)
}

function stripAttribute(attrs: string, name: string): string {
  const at = attributeAt(attrs, name)
  return at ? attrs.slice(0, at.start) + attrs.slice(at.end) : attrs
}

/** Whether an attribute is there at all, with or without a value. */
function hasAttribute(attrs: string, name: string): boolean {
  return attributeAt(attrs, name) !== undefined
}

/**
 * A path as a URL names it, decoded enough to see what the filesystem would see. Every scheme is refused (so `file:`
 * and `C:` never get through), as is an absolute path and a host. `undefined` means "do not read this".
 */
function decodeRef(raw: string): string | undefined {
  let value = raw.trim()
  if (!value || value.startsWith("#")) return
  const cut = value.search(/[?#]/)
  if (cut >= 0) value = value.slice(0, cut)
  value = value.trim()
  if (!value) return
  // A path can be encoded more than once; keep decoding while it changes, so %252e%252e is seen as .. too.
  for (let round = 0; round < 4; round++) {
    let next: string
    try {
      next = decodeURIComponent(value)
    } catch {
      // A raw "%" is not a URL; one left by a first decode is a real character in a file's name.
      if (round === 0) return
      break
    }
    if (next === value) break
    value = next
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) return
  const slashed = value.replace(/\\/g, "/")
  if (slashed.startsWith("/")) return
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(slashed)) return
  return slashed
}

/** A path already decoded, relative to the page's own folder, or undefined when it could leave it. */
function relativePath(value: string): string | undefined {
  const kept = insidePath(value)
  return kept && partOfAPage(kept) ? kept.join("/") : undefined
}

/** The same for a file of any kind, only to see whether it stands there; it is never read. */
function pageName(raw: string): string | undefined {
  const value = decodeRef(raw)
  const kept = value === undefined ? undefined : insidePath(value)
  return kept?.length && !kept.some((segment) => segment.startsWith(".")) ? kept.join("/") : undefined
}

function insidePath(value: string): string[] | undefined {
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return
  const slashed = value.replace(/\\/g, "/")
  if (slashed.startsWith("/")) return
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(slashed)) return
  const segments = slashed.split("/")
  if (segments.some((segment) => segment === "..")) return
  return segments.filter((segment) => segment !== "." && segment !== "")
}

/**
 * What stands beside a page is not all meant for everybody: only what a page is made of goes into it, by its ending,
 * and never a hidden file or folder. A page that names `.env` or `customers.json` as its picture gets nothing.
 */
function partOfAPage(segments: string[]): boolean {
  if (segments.some((segment) => segment.startsWith("."))) return false
  return mimeOf(segments.at(-1) ?? "") !== undefined
}

/** A path relative to the page's own folder, or undefined when it could leave it. */
function pageRef(raw: string): string | undefined {
  const value = decodeRef(raw)
  return value === undefined ? undefined : relativePath(value)
}

/** A CSS url() relative to the stylesheet's own folder, kept inside the page's folder. */
function cssRef(basePath: string, raw: string): string | undefined {
  const value = decodeRef(raw)
  if (!value) return
  const out = basePath.split("/").slice(0, -1)
  for (const segment of value.split("/")) {
    if (segment === "..") {
      if (out.length === 0) return
      out.pop()
    } else if (segment !== "." && segment !== "") {
      out.push(segment)
    }
  }
  return partOfAPage(out) ? out.join("/") : undefined
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
}

/** The first signs of the pictures and films the cloud cannot check: avif, heic, mp4, webm, tiff, ico, jxl, bmp. */
const UNCHECKED = /^(?:[\s\S]{4}ftyp|\x1a\x45\xdf\xa3|II\*\0|MM\0\*|\0\0[\x01\x02]\0|\0\0\0\x0c|\xff\x0a|BM)/

/**
 * A file as the page carries it, or undefined when the cloud would refuse the whole page for it: a picture of a kind it
 * cannot check, whatever its ending says, or a drawing that is not plain text or has abbreviations of its own.
 */
function dataUri(path: string, bytes: Uint8Array): string | undefined {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const kind = mimeOf(path)
  if (
    kind === "image/svg+xml"
      ? /<!ENTITY|\0/i.test(file.toString("latin1"))
      : UNCHECKED.test(file.toString("latin1", 0, 12))
  )
    return
  return `data:${mimeOf(path)};base64,${Buffer.from(bytes).toString("base64")}`
}

function mimeOf(path: string): string | undefined {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  return extension !== undefined && Object.hasOwn(MIME, extension) ? MIME[extension] : undefined
}

const escapeStyle = (css: string) => css.replace(/<\/style/gi, "<\\/style")
const escapeScript = (js: string) => js.replace(/<\/script/gi, "<\\/script")
const escapeAttribute = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/** The page's own title, made plain, or the file's name when it has none. */
function pageTitle(html: string, fallback: string): string {
  const title = tagsOf(html).find((tag) => tag.name === "title")?.body
  const text = title ? decodeEntities(title.replace(/<[^<>]*>/g, " ")) : ""
  return (
    text
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || fallback
  )
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]+);/gi, (all, code: string) => {
    if (code.startsWith("#")) {
      const value =
        code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
      return Number.isFinite(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : all
    }
    const name = code.toLowerCase()
    return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : all
  })
}

export type BesideRead = { bytes: Uint8Array } | { tooBig: true } | { missing: true }

/**
 * Read one file beside the page, and never one that is not: every segment is checked as it is walked, a symbolic
 * link is refused even as a parent, the final file must still be the same file after it is opened, and it must lie
 * under the page's own folder once its real path is known. `budget` is shared by all reads of one page.
 */
export function readBeside(root: string, rel: string, budget: { left: number }): BesideRead {
  const clean = pageRef(rel)
  if (!clean) return { missing: true }
  return readBesideDecoded(root, clean, budget)
}

/** The same walk for a path `inlinePage` has already decoded. */
function readBesideDecoded(root: string, rel: string, budget: { left: number }): BesideRead {
  const clean = relativePath(rel)
  if (!clean) return { missing: true }
  let base: string
  try {
    base = realpathSync(root)
  } catch {
    return { missing: true }
  }
  const segments = clean.split("/")
  let current = base
  for (const segment of segments.slice(0, -1)) {
    current = join(current, segment)
    let stat
    try {
      stat = lstatSync(current)
    } catch {
      return { missing: true }
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) return { missing: true }
  }
  const file = join(current, segments[segments.length - 1] ?? "")
  let before
  try {
    before = lstatSync(file)
  } catch {
    return { missing: true }
  }
  if (before.isSymbolicLink() || !before.isFile()) return { missing: true }
  let real: string
  try {
    real = realpathSync(file)
  } catch {
    return { missing: true }
  }
  const prefix = base.endsWith(sep) ? base : base + sep
  if (real !== base && !real.startsWith(prefix)) return { missing: true }
  let fd: number
  try {
    // O_NOFOLLOW closes the moment between the checks above and the open; where it is not there, the fstat below is.
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch {
    return { missing: true }
  }
  try {
    const after = fstatSync(fd)
    if (!after.isFile()) return { missing: true }
    if (after.dev !== before.dev || after.ino !== before.ino) return { missing: true }
    if (after.size > budget.left) return { tooBig: true }
    const buffer = Buffer.alloc(after.size)
    let offset = 0
    while (offset < after.size) {
      const got = readSync(fd, buffer, offset, after.size - offset, offset)
      if (got <= 0) break
      offset += got
    }
    if (offset !== after.size) return { missing: true }
    budget.left -= offset
    return { bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, offset) }
  } catch {
    return { missing: true }
  } finally {
    closeSync(fd)
  }
}

/** More names than this help nobody. */
const MOST_MISSING = 20

export type LoadedPage =
  | {
      ok: true
      path: string
      realPath: string
      title: string
      html: string
      hash: string
      sizeBytes: number
      /** What the page names on this computer and does not take along. */
      missing: string[]
    }
  | { ok: false; reason: "notHtml" | "unread" | "tooBig" }

/**
 * Read a page from this computer, with everything beside it that can be put into it. Only a real `.html` or `.htm`
 * file is read, and the raw file and the finished page are each kept to MAX_PAGE_BYTES.
 */
export async function loadHtmlPage(path: string): Promise<LoadedPage> {
  if (!/\.html?$/i.test(path)) return { ok: false, reason: "notHtml" }
  let given: string
  try {
    given = resolve(path)
  } catch {
    return { ok: false, reason: "unread" }
  }
  let realPath: string
  try {
    // A link that stands for a file somewhere else is not this page, as with the files beside it: its name says nothing
    // about what would become public.
    if (lstatSync(given).isSymbolicLink()) return { ok: false, reason: "unread" }
    realPath = realpathSync(given)
  } catch {
    return { ok: false, reason: "unread" }
  }
  let stats
  try {
    stats = statSync(realPath)
  } catch {
    return { ok: false, reason: "unread" }
  }
  if (!stats.isFile()) return { ok: false, reason: "unread" }
  if (stats.size > MAX_PAGE_BYTES) return { ok: false, reason: "tooBig" }
  let raw: Buffer
  try {
    raw = readFileSync(realPath)
  } catch {
    return { ok: false, reason: "unread" }
  }
  if (raw.byteLength > MAX_PAGE_BYTES) return { ok: false, reason: "tooBig" }
  const source = raw.toString("utf8").replace(/^\uFEFF/, "")
  const root = dirname(realPath)
  const budget = { left: MAX_PAGE_BYTES }
  let over = false
  const read: PageRead = (rel) => {
    const result = readBesideDecoded(root, rel, budget)
    if ("tooBig" in result) {
      over = true
      return undefined
    }
    return "bytes" in result ? result.bytes : undefined
  }
  const missing = new Set<string>()
  const html = await inlinePage(source, read, {
    missing: (name) => {
      // A link of the page to itself is no other file.
      if (name.replace(/^\.\//, "") !== basename(realPath) && missing.size < MOST_MISSING)
        missing.add(name.slice(0, 200))
    },
    stands: (name) => {
      try {
        return lstatSync(join(root, name)).isFile()
      } catch {
        return false
      }
    },
  })
  const size = Buffer.byteLength(html, "utf8")
  if (over || size > MAX_PAGE_BYTES) return { ok: false, reason: "tooBig" }
  const fallback = basename(given).replace(/\.html?$/i, "") || basename(given)
  const title = pageTitle(source, fallback)
  // Of the finished page: a changed stylesheet or picture beside it is a changed page.
  const hash = createHash("sha256").update(html).digest("hex")
  return { ok: true, path: given, realPath, title, html, hash, sizeBytes: size, missing: [...missing] }
}

/** A path as a key: absolute, one separator, no trailing one, and Windows' own case folding. */
export function pathKey(path: string): string {
  const key = resolve(path).replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "")
  return process.platform === "win32" ? key.toLowerCase() : key
}

/** What this computer remembers about one shared page. No page contents, and no account secret. */
export type PageRecord = {
  /** The file as the app named it, so the card can find it again. */
  path: string
  /** The same file with every symbolic link resolved, which is what identifies it. */
  realPath: string
  id: string
  url: string
  title: string
  hash: string
}

const MAX_RECORDS = 200

const bookFile = (home: string) => join(home, "pages.json")

type RawBook = { version: 1; accounts: Record<string, unknown> }

function readBook(home: string): RawBook {
  try {
    const value = recordOf(JSON.parse(readFileSync(bookFile(home), "utf8")))
    const accounts = recordOf(value.accounts)
    return { version: 1, accounts }
  } catch {
    return { version: 1, accounts: {} }
  }
}

/**
 * The book a change is written into. A file that cannot be read is an error, never an empty book: writing it would
 * drop every account's records it never saw. One that is there and damaged is put aside, whole, and a new book begins:
 * left in its place, no share would be remembered ever again, and each new version would get a second link.
 */
function readBookToChange(home: string): RawBook {
  let text: string
  try {
    text = readFileSync(bookFile(home), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, accounts: {} }
    throw error
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    renameSync(bookFile(home), `${bookFile(home)}.damaged`)
  }
  return { version: 1, accounts: recordOf(recordOf(value).accounts) }
}

/**
 * The pages this account shared from this computer, as far as the record can be read. `account` is the opaque id
 * core's panels pass in (account.ts, accountIdOf).
 */
export function readPageBook(home: string, account: string): PageRecord[] {
  const rows = readBook(home).accounts[account]
  if (!Array.isArray(rows)) return []
  return rows
    .flatMap((row) => {
      const item = recordOf(row)
      if (typeof item.path !== "string" || !item.path) return []
      if (typeof item.realPath !== "string" || !item.realPath) return []
      if (typeof item.id !== "string" || !PAGE_ID.test(item.id)) return []
      if (typeof item.url !== "string" || !isHttps(item.url)) return []
      if (typeof item.title !== "string") return []
      if (typeof item.hash !== "string" || !/^[a-f0-9]{64}$/iu.test(item.hash)) return []
      return [
        {
          path: item.path,
          realPath: item.realPath,
          id: item.id,
          url: item.url,
          title: item.title,
          hash: item.hash.toLowerCase(),
        },
      ]
    })
    .slice(-MAX_RECORDS)
}

/**
 * Change the account's record, and leave every other account's exactly as it was. Read and written in one go: two
 * shares at once each add to what is there now, never to what was there when they began.
 */
export function changePageBook(home: string, account: string, change: (now: PageRecord[]) => PageRecord[]): void {
  const now = readPageBook(home, account)
  const next = change(now)
  if (next.length === now.length && next.every((record, index) => record === now[index])) return
  const book = readBookToChange(home)
  book.accounts[account] = next.slice(-MAX_RECORDS)
  mkdirSync(home, { recursive: true })
  const file = bookFile(home)
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(book, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, file)
}

/** The cloud's refusal, in the one word the app turns into a sentence. */
export function pageReason(error: unknown): PageReason {
  if (error instanceof PageOffline) return "offline"
  if (error instanceof CloudRefusal) {
    if (error.code === "page_taken_down") return "takenDown"
    if (error.code === "pages_blocked") return "blocked"
    if (error.code === "pages_no_room") return "room"
    if (error.status === 429) return "slow"
    if (error.code === "page_picture_kind" || error.code === "page_too_many_pictures") return "pictures"
    if (error.status === 413) return "413"
    if (error.status === 409) return "409"
    if (error.status === 422) return "422"
    if (error.status === 503) return "503"
  }
  return "failed"
}

/** The account's shared pages, each with the local file it came from and whether that file changed since. */
export async function pagesFor(
  cloud: string,
  session: string,
  account: string,
  home: string,
  send: Fetch = fetch,
): Promise<{ pages: SharedPage[] }> {
  // A page shared while the list was on its way is not in it, and stays remembered.
  const before = new Set(readPageBook(home, account).map((record) => record.id))
  const remote = await pagesListed(cloud, session, send).catch((error: unknown) => {
    // Where nobody can share there is nothing to list; the share itself says why. A cloud from before pages answers 404.
    if (error instanceof CloudRefusal && (error.code === "pages_unavailable" || error.status === 404)) return undefined
    throw error
  })
  if (!remote) return { pages: [] }
  // A row this app cannot read still names a page the cloud has: its record must stay, or sharing the same file again
  // would make a second link. Only an id the cloud no longer sends is forgotten.
  const live = new Set(
    remote.rows.flatMap((row) => {
      const id = recordOf(row).id
      return typeof id === "string" && PAGE_ID.test(id) ? [id] : []
    }),
  )
  try {
    changePageBook(home, account, (now) => now.filter((record) => live.has(record.id) || !before.has(record.id)))
  } catch {
    // The list is still true; only the record of which file it came from could not be tidied.
  }
  const byId = new Map(readPageBook(home, account).map((record) => [record.id, record]))
  const pages: SharedPage[] = []
  for (const page of remote.pages) {
    const record = byId.get(page.id)
    pages.push(record ? { ...page, path: record.path, changed: await changedSince(record) } : page)
  }
  return { pages }
}

/** Made again from its file and what stands beside it: is it still the page that was shared? */
async function changedSince(record: PageRecord): Promise<boolean> {
  const now = await loadHtmlPage(record.realPath).catch(() => undefined)
  return !now?.ok || now.hash !== record.hash
}

/** Whether a file, with every link resolved, stands inside a folder, with every link resolved. */
function reallyInside(realPath: string, folder: string): boolean {
  if (!isAbsolute(folder)) return false
  try {
    const way = relative(realpathSync(folder), realPath)
    return way !== "" && !isAbsolute(way) && way !== ".." && !way.startsWith(`..${sep}`)
  } catch {
    return false
  }
}

/** The shares under way, one after the other for a file: two at once would make two links to it. */
const sharing = new Map<string, Promise<unknown>>()

/**
 * Share one page from this computer, or put its new version behind the link it already has. The file is read here,
 * never by the app, and only a real .html/.htm file of at most 5 MB is read. A refusal is a word, not an exception, so
 * the app can say what happened without showing the cloud's own words. Null means the saved session is no longer
 * accepted: the app asks for a sign-in, as it does when nobody is signed in.
 */
export async function sharePageAt(
  cloud: string,
  session: string,
  account: string,
  home: string,
  path: string,
  send: Fetch = fetch,
  folder?: string,
): Promise<ShareAnswer | null> {
  let loaded: LoadedPage
  try {
    loaded = await loadHtmlPage(path)
  } catch {
    return { page: null, reason: "unread" }
  }
  if (!loaded.ok) return { page: null, reason: loaded.reason === "tooBig" ? "413" : loaded.reason }
  // The app compares names; a folder on the way can be a link that leads elsewhere, so here the real places are compared.
  if (folder !== undefined && !reallyInside(loaded.realPath, folder)) return { page: null, reason: "unread" }
  if (importsBeside(loaded.html)) return { page: null, reason: "imports" }
  const key = pathKey(loaded.realPath)
  const turn = JSON.stringify([home, account, key])
  const mine = (sharing.get(turn) ?? Promise.resolve()).then(() =>
    shareLoaded(cloud, session, account, home, loaded, key, send),
  )
  sharing.set(turn, mine)
  try {
    return await mine
  } catch (error) {
    if (error instanceof CloudRefusal && error.status === 401) return null
    throw error
  } finally {
    if (sharing.get(turn) === mine) sharing.delete(turn)
  }
}

/** Never throws: a refusal is a word, except that a 401 means the sign-in itself has to be made again. */
async function shareLoaded(
  cloud: string,
  session: string,
  account: string,
  home: string,
  loaded: Extract<LoadedPage, { ok: true }>,
  key: string,
  send: Fetch,
): Promise<ShareAnswer> {
  const remembered = readPageBook(home, account).find((record) => pathKey(record.realPath) === key)
  let page: Page
  try {
    page = remembered
      ? await pageShare(cloud, session, { id: remembered.id, title: loaded.title, html: loaded.html }, send).catch(
          (error: unknown) => {
            // The remembered page is gone from the cloud; a new one keeps the person's file shareable.
            if (error instanceof CloudRefusal && error.status === 404)
              return pageShare(cloud, session, { title: loaded.title, html: loaded.html }, send)
            throw error
          },
        )
      : await pageShare(cloud, session, { title: loaded.title, html: loaded.html }, send)
  } catch (error) {
    // A 401 means the saved session is no longer accepted: the sheet asks for a sign-in, as it does when none is saved.
    if (error instanceof CloudRefusal && error.status === 401) throw error
    return { page: null, reason: pageReason(error) }
  }
  const record: PageRecord = {
    path: loaded.path,
    realPath: loaded.realPath,
    id: page.id,
    url: page.url,
    title: page.title || loaded.title,
    hash: loaded.hash,
  }
  try {
    changePageBook(home, account, (now) => [
      ...now.filter((item) => item.id !== record.id && pathKey(item.realPath) !== key),
      record,
    ])
  } catch {
    // The link is made and works; failing the share now would say otherwise. It is just not remembered here.
  }
  return {
    page: { ...page, path: record.path, changed: false },
    ...(loaded.missing.length ? { missing: loaded.missing } : {}),
  }
}

/** Take a page back; only a confirmed answer forgets which file it was. */
export async function takeBackPageFrom(
  cloud: string,
  session: string,
  account: string,
  home: string,
  id: string,
  send: Fetch = fetch,
): Promise<{ taken: boolean }> {
  const taken = await pageTakeBack(cloud, session, id, send)
  if (taken) {
    try {
      changePageBook(home, account, (now) => now.filter((record) => record.id !== id))
    } catch {
      // The cloud has confirmed the take-back; a record that cannot be tidied is pruned by the next list.
    }
  }
  return { taken }
}
