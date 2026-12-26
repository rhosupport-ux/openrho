export * as GuardJudge from "./judge.js"

import type { Guard } from "@openrho/schema/guard"
import { GuardBig } from "./big.js"
import { find, type Finding, type Look } from "./finding.js"
import type { GuardPlace } from "./place.js"
import { GuardReading } from "./reading.js"
import { GuardShell } from "./shell.js"

/** What a tool knows about its own request and the rules do not need. It never leaves the engine. */
export interface Facts {
  readonly shell?: {
    readonly command: string
    /** The shell's name, such as `bash`. */
    readonly program: string
    readonly folder: string
    /** The paired computer it runs on; not set for this one. */
    readonly machine?: string
  }
  readonly connector?: {
    readonly server: string
    readonly tool: string
    readonly readOnly?: boolean
    readonly destructive?: boolean
    /** What our own connector lists one call at, in dollars. */
    readonly price?: number
    /** This one call: a yes to it is not a yes to the next. */
    readonly call?: string
    /** The run of the Code Mode script that makes the call. */
    readonly run?: string
    /** What the input says this call does, where one tool does many things. */
    readonly operation?: string
  }
  readonly web?: { readonly method: string; readonly url: string }
  /**
   * A job big enough to say what it will use first: what a script will start or make, before it runs. The key names the
   * job, so the same work after a yes is not asked again.
   */
  /** `direct` is for helpers a chat starts itself; without it the job is a Code Mode script's. */
  readonly big?: { readonly job: GuardBig.Job; readonly key: string; readonly direct?: boolean }
  /** A setting of OpenRho this request changes: its name as a person says it, and the values before and after. */
  readonly setting?: { readonly name: string; readonly before: string; readonly after: string }
  /** In the agent's own words. */
  readonly why?: string
}

export interface Input {
  readonly action: string
  readonly resources: readonly string[]
  readonly facts?: Facts
  readonly mode: Guard.Mode
  readonly place: GuardPlace.Place
  readonly look: Look
}

// What only reads, thinks or asks. Every other tool changes something, as far as "Ask me first" knows.
const READS = new Set([
  // Ringing changes nothing. Asked as a change, one yes would cover every agent; the plain card keeps it per agent.
  "call",
  "read",
  "glob",
  "grep",
  "list",
  "external_directory",
  "webfetch",
  "websearch",
  "skill",
  "question",
  "subagent",
  "execute",
  "todowrite",
  "classify",
  "openrho_list_mcp_events",
  "openrho_list_mcp_resources",
  "openrho_read_mcp_resource",
])

/** The big things a request would do; with "ask", every change. */
export function judge(input: Input): Finding[] {
  const found = big(input).map((item) => find.here(item, input.place))
  if (input.mode !== "ask" || found.length > 0) return found
  return changes(input)
}

function big(input: Input): Finding[] {
  const { action, facts, place, resources } = input
  // A script's job says the paid calls it makes are the ones its own card showed; helpers started one by one have none.
  if (facts?.big)
    return GuardBig.when(facts.big.job)
      ? [
          GuardBig.finding({
            job: { ...facts.big.job, ...(facts.big.direct ? {} : { script: true }) },
            key: facts.big.key,
          }),
        ]
      : []
  if (facts?.connector) return connector(facts.connector)
  if (facts?.web) return web(facts.web)
  if (action === "shell") {
    if (facts?.shell?.machine !== undefined)
      return [server(facts.shell.machine, GuardReading.elsewhere(facts.shell.command) ? "look" : "change")]
    if (facts?.shell)
      return GuardShell.judge({
        command: facts.shell.command,
        shell: facts.shell.program,
        place: place.enter(facts.shell.folder),
        look: input.look,
      })
    return resources.flatMap((resource) => {
      const call = /^openrho api (\w+) (\S+)/.exec(resource)
      if (call) return own(call[1], call[2])
      return GuardShell.judge({ command: resource, shell: "bash", place, look: input.look })
    })
  }
  if (action === "edit" || action === "read")
    return find.unique(
      resources.flatMap((resource) => {
        const far = elsewhere(resource)
        if (far) return [server(far, action === "read" ? "look" : "change")]
        if (action === "edit") return GuardShell.write(place, resource)
        const where = place.judge(resource)
        return where.sort === "key" ? [find.secret(where.path, where.path)] : []
      }),
    )
  if (action === "connectors_add") return resources.map((id) => find.connect(id))
  if (action === "openrho_settings")
    return resources.map((name) =>
      find.setting(
        name,
        facts?.setting ? `${facts.setting.name} from ${facts.setting.before} to ${facts.setting.after}` : name,
      ),
    )
  if (action === "connectors_on") return resources.map((id) => find.connect(id, true))
  if (action === "machine_forward") return resources.map((resource) => server(resource.split(":")[0], "change"))
  return []
}

function changes(input: Input): Finding[] {
  const { action, facts, resources } = input
  if (facts?.connector) return []
  if (action === "edit") return [find.change("file", resources[0] ?? "", "edit", "change files in this folder")]
  if (action === "shell") {
    const text = facts?.shell?.command ?? resources[0] ?? ""
    if (facts?.shell && reads(facts.shell.command, facts.shell.program)) return []
    const words = (GuardShell.read(text, facts?.shell?.program ?? "bash") ?? []).map((item) =>
      item.words
        .filter((word) => !word.startsWith("-"))
        .slice(0, 2)
        .join(" "),
    )
    const named = Array.from(new Set(words)).filter(Boolean)
    // One plain command can be allowed by its name, a chain of them only as it is written.
    return named.length === 1
      ? [find.change("command", text, `run:${named[0]}`, `${named[0]} ...`)]
      : [find.change("command", text, `run:${text}`, text)]
  }
  return READS.has(action) ? [] : [find.change("tool", action, `tool:${action}`, action)]
}

const reads = (command: string, program: string) =>
  (GuardShell.read(command, program) ?? [{ words: ["?"], text: command }]).every((item) =>
    GuardReading.command(item.words, item.text),
  )

const server = (host: string, level: Guard.Level) => find.server(host, level, undefined, host)

/** The paired computer a path is on: `gpu:~/x` is on gpu, `C:/x` is a disk here. */
const elsewhere = (resource: string) =>
  resource.startsWith("wrk_")
    ? undefined
    : /^([A-Za-z0-9][\w-]+):(?:\/(?!\/)|~|[A-Za-z]:[\\/]|\\|\*$)/.exec(resource)?.[1]

const LOOKS = new Set([
  "get",
  "list",
  "search",
  "read",
  "find",
  "fetch",
  "show",
  "status",
  "history",
  "view",
  "query",
  "describe",
  "count",
  "check",
  "lookup",
  "download",
])
const PAYS = new Set([
  "buy",
  "purchase",
  "pay",
  "payment",
  "checkout",
  "order",
  "subscribe",
  "charge",
  "refund",
  "payout",
  "topup",
  "rent",
  "book",
  "donate",
])
/** With one of these beside it, moving or sending is moving money. */
const MONEY = new Set(["money", "funds", "balance", "currency"])
const MOVES = new Set(["transfer", "send", "withdraw", "convert"])
/** A transfer is also one of files, a repository or a call: it is money when the name says so or says nothing else. */
const BANK = new Set(["create", "make", "initiate", "new", "wire", "bank", "transfer"])
const SENDS = new Set([
  "send",
  "reply",
  "post",
  "publish",
  "tweet",
  "comment",
  "share",
  "invite",
  "forward",
  "message",
  "email",
  "announce",
  "submit",
  "broadcast",
])
const DELETES = new Set([
  "delete",
  "remove",
  "destroy",
  "purge",
  "trash",
  "drop",
  "terminate",
  "erase",
  "wipe",
  "clear",
  "empty",
  "cancel",
  "clean",
  "cleanup",
  "prune",
  "expunge",
])

/** A connector says itself what its tools do. Its word is taken for less only where the tool's own name agrees. */
function connector(input: NonNullable<Facts["connector"]>): Finding[] {
  const makes = GuardBig.makes(input.server, input.tool, input.price)
  const job: GuardBig.Job =
    makes === undefined
      ? {}
      : { paid: { makes, size: 1, ...(input.price === undefined ? {} : { price: input.price }) } }
  if (!GuardBig.when(job)) return does(input)
  return [
    GuardBig.finding({
      job,
      key: `connector:${input.tool}:${input.call ?? ""}`,
      title: `make ${GuardBig.size(job)} with ${input.server}`,
      ...(input.run === undefined ? {} : { run: input.run }),
    }),
    ...does(input),
  ]
}

const wordsOf = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)

/** A transfer of one of these moves no money. */
const THINGS = new Set(["file", "folder", "repo", "repository", "ownership", "call", "data"])
/** An operation that begins with one of these only reads; `GMAIL_FETCH_EMAILS` names its app first. */
const READING = new Set(["get", "list", "fetch", "search", "read", "retrieve", "find", "query", "lookup"])
/** Words that say how, never what. */
const HOW = new Set(
  "post put patch delete execute run call request write api operation action create add update set make send do tool multi manage handle".split(
    " ",
  ),
)
const one = (word: string) => word.replace(/s$/, "")
const credit = (words: readonly string[]) => words.includes("credit") && words.includes("note")

/** Whether a tool's name says it is one tool for many things. A pull request is not one. */
export function general(tool: string) {
  const words = wordsOf(tool)

  return (
    words.some((word) => word === "api" || word === "execute" || word === "graphql") ||
    /(?:^|_)(?:http|api|make|send|raw)_request$|^request$/.test(words.join("_"))
  )
}

/** What one field, or a tool's name, says: money, only reading, something else, or nothing that can be told. */
function field(value: string): "money" | "other" | "unknown" {
  const what = wordsOf(value).map(one)
  // An app's own slug names the app first: `SHOPIFY_LIST_ORDERS`.
  if (READING.has(what[0] ?? "") || (/^[A-Z\d]+_/.test(value) && READING.has(what[1] ?? ""))) return "other"
  if (what.includes("transfer")) return what.some((word) => THINGS.has(word)) ? "other" : "money"
  // A credit note can pay money back.
  if (what.some((word) => PAYS.has(word) || word === "subscription" || word === "currency") || credit(what))
    return "money"

  return what.some((word) => word.length > 2 && !HOW.has(word) && !/\d/.test(word)) ? "other" : "unknown"
}

/** Whether one operation says money, cannot be told, or is something else: money in any of its fields wins. */
function read(operation: string): "money" | "other" | "unknown" {
  const fields = operation.split(";")
  const reads = fields.includes("http:read")
  // `~` marks where the call goes: a GET calms that, and nothing that says what to do.
  const said = fields
    .filter((item) => !item.startsWith("http:") && !(reads && item.startsWith("~")))
    .map((item) => field(item.replace(/^~/, "")))
  if (said.includes("money")) return "money"
  if (reads) return "other"
  // A field that was there and could not be used leaves the whole call unread.
  if (fields.includes("http:unread")) return "unknown"

  return said.includes("other") ? "other" : "unknown"
}

/**
 * What a general writing tool is told to do decides, not its name. Money when the operation says so, and also when it
 * cannot be told: then no yes may last.
 */
function told(input: NonNullable<Facts["connector"]>, looks: boolean): Finding | undefined {
  const words = wordsOf(input.tool)
  const made = general(input.tool) && (!looks || words.includes("execute") || words.includes("graphql"))
  if (input.readOnly === true || (input.operation === undefined && !made)) return undefined
  const operations = (input.operation ?? "").split(",")
  const money = operations.find((operation) => read(operation) === "money")
  if (money !== undefined)
    return find.money(`${input.server}: ${money.replaceAll("~", "").replaceAll(";", " ").trim()}`)
  if (operations.every((operation) => read(operation) === "other")) return undefined
  // A tool made for one thing says by its name what an unreadable word of its input does: `issue_write`, `create`.
  if (!general(input.tool) && field(input.tool) === "other") return undefined

  return find.money(`${input.server}: ${input.tool} (may be a payment)`)
}

function does(input: NonNullable<Facts["connector"]>): Finding[] {
  const words = wordsOf(input.tool)
  // "list_and_clean" does more than list.
  const looks = words.some((word) => LOOKS.has(word)) && !words.includes("and") && !words.includes("then")
  const says = (set: ReadonlySet<string>) => !looks && words.some((word) => set.has(word))
  // `create_refunds` is a refund as much as `create_refund` is.
  const singles = words.map(one)
  const transfers =
    !looks &&
    singles.some((word) => MOVES.has(word)) &&
    (words.some((word) => MONEY.has(word)) || (singles.includes("transfer") && singles.every((word) => BANK.has(word))))
  if ((!looks && (singles.some((word) => PAYS.has(word)) || credit(singles))) || transfers)
    return [find.money(`${input.server}: ${input.tool}`)]
  const spent = told(input, looks)
  if (spent) return [spent]
  if (input.readOnly === true && input.destructive !== true && !says(SENDS) && !says(DELETES)) return []
  if (says(SENDS)) return [find.connector(input.server, input.tool, "send")]
  if (says(DELETES) || (input.destructive === true && input.readOnly !== true))
    return [find.connector(input.server, input.tool, "delete")]
  return [find.connector(input.server, input.tool, input.readOnly === undefined ? "unmarked" : "write")]
}

function web(input: NonNullable<Facts["web"]>): Finding[] {
  if (/^(?:GET|HEAD|OPTIONS)$/i.test(input.method)) return []
  return GuardShell.judge({
    command: `curl -X ${input.method.toUpperCase().replace(/[^A-Z]/g, "")} '${input.url.replaceAll("'", "%27")}'`,
    shell: "bash",
    place: NOWHERE,
    look: NOTHING,
  })
}

/** What an agent may do, the answers to its questions, and how it may reach the person: theirs alone to say. */
export const PERSONAL =
  /^\/api\/(?:guard|permission|experimental\/notice-rules|session\/[^/]+\/(?:guard|permission))/

/** What a press on our dearer tools buys, in the person's words. */
const PAID = new Map([
  ["image.generate", "a picture from Imagine"],
  ["image.edit", "a picture from Imagine"],
  ["shaperho.make", "a 3D model from ShapeRho"],
])

/** Our own door, used by a program the agent wrote. */
function own(method: string, path: string): Finding[] {
  const route = serverRoute(path)
  // Behind this door stands another computer's own API: reading there is somebody's files too, and its cards and its
  // guard are the person's to answer as they are here.
  const far = /^\/api\/(?:experimental\/)?rhobear\/computers\/([^/]+)\/c(\/.*)?$/.exec(route)
  if (far) {
    if (PERSONAL.test(far[2] ?? ""))
      return [find.rules(route)]
    const found = account(route, "account.computer", "use another of your computers")
    // A paid door there is asked as money too. A yes holds for the computer it was given for.
    const paid = own(method, far[2] ?? "").filter((finding) => finding.kind === "money")
    return [...paid, { ...found, key: `${found.key}:${far[1]}` }]
  }
  if (PERSONAL.test(route)) return [find.rules(route)]
  // Where a chat works, and its files on the way: the window's side may be read, a server's side only by its owner.
  const looking = /^(?:get|head)$/i.test(method)
  const moving = /^\/api\/(?:experimental\/)?(rhobear\/)?keep-running(?:\/|$)/.exec(route)
  if (moving && /\/go-with-keys\b/.test(route))
    return [account(route, "account.move.keys", "move a chat to an always-on server, with files that hold keys")]
  if (moving && !(looking && moving[1]))
    return [account(route, "account.move", "move a chat between this computer and an always-on server")]
  if (looking) return /credential|secret|key-door/.test(route) ? [find.secret(route, route)] : []
  const deleting = /^delete$/i.test(method)
  // A page that is shared opens for everybody with its link.
  if (/^\/api\/(?:experimental\/)?rhobear\/pages/.test(route) && !deleting) return [pageShare(route)]
  // The account's own keys, its checkout, its phone line, and whether a phone may steer this computer.
  if (/^\/api\/(?:experimental\/)?rhobear\/keys/.test(route))
    return [
      account(
        route,
        deleting ? "account.key.revoke" : "account.key",
        deleting ? "remove an API key from your RHOBEAR account" : "make an API key for your RHOBEAR account",
      ),
    ]
  if (/^\/api\/(?:experimental\/)?rhobear\/checkout/.test(route))
    return [account(route, "account.checkout", "open a checkout for your RHOBEAR account")]
  // One of our tools is paid from the account's credit or plan. Only the list of voices is free (core/rho/tools.ts).
  const tool = /^\/api\/(?:experimental\/)?rhobear\/tools\/(.*)$/.exec(route)?.[1]
  if (tool !== undefined && tool !== "voices.list") return [find.money(PAID.get(tool) ?? "one of our tools")]
  // An order of pictures is paid from the account's credit.
  if (/^\/api\/(?:experimental\/)?rhobear\/picture/.test(route)) return [find.money("pictures from Imagine")]
  if (/^\/api\/(?:experimental\/)?rhobear\/deskrho\/open/.test(route))
    return [account(route, "account.deskrho.open", "open DeskRho for your RHOBEAR account")]
  if (/^\/api\/(?:experimental\/)?rhobear\/deskrho/.test(route))
    return [account(route, "account.deskrho", "change DeskRho for your RHOBEAR account")]
  if (/^\/api\/(?:experimental\/)?rhobear\/remote\/machine/.test(route))
    return [account(route, "account.remove", "remove this computer from your RHOBEAR account")]
  if (/^\/api\/(?:experimental\/)?rhobear\/remote/.test(route))
    return [account(route, "account.remote", "change whether your phone may steer this computer")]
  return /^\/api\/(?:experimental\/)?(?:config|credential|integration|provider|plugin|key-door|pty|persistent-pty|terminals|shell|env-secret|machine|mcp|server|push|automation)/.test(
    route,
  )
    ? [find.rules(route)]
    : []
}

/**
 * The path as the server gets and reads it. A script's call goes out as an http address, which turns a backslash into a
 * slash and walks `..`; the router then reads escapes, takes doubled slashes for one and does not mind capitals. Without
 * this, `//keys`, `%6beys` or `x\..\` in front would walk past the rules.
 */
export function serverRoute(path: string) {
  // The router ends the path at the first `;`, before it reads escapes.
  const sent = (URL.parse(path, "http://openrho.local")?.pathname ?? path).split(/[?#;]/)[0]!
  const one = (route: string) => route.replace(/\/{2,}/g, "/").toLowerCase()
  try {
    return one(decodeURI(sent))
  } catch {
    return one(sent)
  }
}

/** A page the script shares: a publish for everybody with its link, not a deploy of the project. */
function pageShare(route: string): Finding {
  const found = find.publish("site", "a page from this computer", "share a page from this computer", "yes")
  return {
    ...found,
    say: "publish.page",
    title: "share a page from this computer with everybody",
    key: "publish.page",
  }
}

/** One of the account's own routes, in the person's words; a yes in this chat covers the same action. */
function account(route: string, say: string, title: string): Finding {
  return { ...find.rules(route), say, title, key: say, allows: title }
}

const NOTHING: Look = {
  read: () => undefined,
  exists: () => undefined,
  count: () => undefined,
  branch: () => undefined,
  alias: () => undefined,
  own: () => false,
}
const NOWHERE: GuardPlace.Place = {
  folder: "/",
  enter: () => NOWHERE,
  strict: () => NOWHERE,
  resolve: () => undefined,
  judge: (path) => ({ sort: "inside", path, exists: undefined, whole: false }),
  holds: () => true,
}
