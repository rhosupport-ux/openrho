export * as GuardFinding from "./finding.js"

import type { Guard } from "@openrho/schema/guard"
import { ConnectorShop } from "@openrho/schema/connector-shop"
import { createHash } from "node:crypto"

export type Finding = Guard.Finding

/** What the judge may read on the computer the command runs on. Where that is not this one, it knows nothing. */
export interface Look {
  /** A small text file, or nothing. */
  readonly read: (path: string) => string | undefined
  readonly exists: (path: string) => boolean | undefined
  /** How many files a folder holds, counted up to a limit. */
  readonly count: (path: string) => number | undefined
  /** What lies directly in a folder; a folder's name ends in a slash. */
  readonly list?: (path: string) => readonly string[] | undefined
  readonly branch: (folder: string) => string | undefined
  readonly alias: (name: string, folder: string) => string | undefined
  /** The folder's project is the person's own, not a copy of somebody else's. */
  readonly own: (folder: string) => boolean
  /**
   * What git says about a delete there: it has all of it unchanged, it has some of it but not as it is now, or it was
   * told that none of it matters.
   */
  readonly spare?: (path: string) => "kept" | "changed" | "ignored" | undefined
  /** Whether something in the folder looks made by a program. An empty folder does. */
  readonly built?: (path: string) => boolean | undefined
}

const EVERYWHERE = ["folder", "everywhere"] as const
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12)
const short = (text: string) => (text.length > 160 ? `${text.slice(0, 157)}...` : text)

const name = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

const make = (input: Omit<Finding, "always"> & { readonly always?: Finding["always"] }): Finding => ({
  always: EVERYWHERE,
  ...input,
  ...(input.target === undefined ? {} : { target: short(input.target) }),
  allows: short(input.allows),
})

/** A connector the person named themselves, as its row shows it: `family-calendar` is Family calendar. */
const spelled = (id: string) => id.replace(/[-_]+/g, " ").replace(/^./u, (first) => first.toLocaleUpperCase())

export const find = {
  hidden: (text: string) =>
    make({
      kind: "hidden",
      say: /\bcurl\b|\bwget\b|\biwr\b|\birm\b|https?:/i.test(text) ? "hidden.internet" : "hidden.command",
      title: "run something nobody can read beforehand",
      undo: "unknown",
      key: `hidden:${hash(text)}`,
      allows: text,
      always: [],
    }),
  wipe: (target: string) =>
    make({
      kind: "wipe",
      say: "wipe",
      title: `wipe ${short(target)}`,
      target,
      undo: "no",
      key: `wipe:${target}`,
      allows: target,
      always: [],
    }),
  remove: (what: "folder" | "many" | "outside" | "work", target: string, count: number | undefined) =>
    make({
      kind: "delete",
      say: `delete.${what}`,
      title: {
        folder: `delete the whole folder ${name(target)}`,
        many: `delete many files in ${name(target)}`,
        outside: `delete ${name(target)}, outside this chat's folder`,
        work: "throw away work that is not saved in git",
      }[what],
      target,
      ...(count === undefined ? {} : { count }),
      undo: "no",
      key: `delete:${target}`,
      allows: what === "work" ? target : `delete ${target}`,
      always: what === "work" ? ["folder"] : EVERYWHERE,
    }),
  overwrite: (target: string) =>
    make({
      kind: "overwrite",
      say: "overwrite",
      title: `change ${name(target)}, outside this chat's folder`,
      target,
      undo: "no",
      key: `overwrite:${target}`,
      allows: `change ${target}`,
    }),
  /** A chat in the home folder is asked about the files there too, and they are not outside its folder. */
  here: (item: Finding, place: { readonly holds: (path: string) => boolean }): Finding => {
    const say = { "delete.outside": "delete.here", overwrite: "overwrite.here" }[item.say]
    if (say === undefined || item.target === undefined || !place.holds(item.target)) return item
    return { ...item, say, title: item.title.replace(/outside this chat's folder$/, "in this chat's folder") }
  },
  send: (what: "mail" | "web" | "github" | "connector", target: string, key: string) =>
    make({
      kind: "send",
      say: `send.${what}`,
      title: {
        mail: "send a mail in your name",
        web: `send something to ${target || "the internet"}`,
        github: "post on GitHub in your name",
        connector: "send something in your name",
      }[what],
      target,
      undo: "no",
      key: `send:${key}`,
      allows:
        `${{ mail: "send mail", web: "send to", github: "post on GitHub:", connector: "send with" }[what]} ${what === "mail" ? "" : target}`.trim(),
    }),
  publish: (
    what: "main" | "force" | "branch" | "package" | "site",
    target: string,
    allows: string,
    undo: Finding["undo"],
  ) =>
    make({
      kind: "publish",
      say: `publish.${what}`,
      title: {
        main: `put your work on ${target}`,
        force: `overwrite ${target} for everybody`,
        branch: `delete ${target} for everybody`,
        package: "publish a package for everybody",
        site: "put a new version online",
      }[what],
      target,
      undo,
      key: `publish:${allows}`,
      allows,
      always: what === "force" || what === "branch" ? ["folder"] : EVERYWHERE,
    }),
  money: (target: string) =>
    make({
      kind: "money",
      say: "money",
      title: `spend money: ${target}`,
      target,
      undo: "no",
      key: `money:${target}`,
      allows: target,
      always: [],
    }),
  secret: (target: string, key: string) =>
    make({
      kind: "secret",
      say: "secret.read",
      title: `read ${target}`,
      target,
      undo: "unknown",
      key: `secret:${key}`,
      allows: `read ${target}`,
    }),
  secretWrite: (target: string) =>
    make({
      kind: "secret",
      say: "secret.write",
      title: `change ${target}, a key file`,
      target,
      undo: "no",
      key: `secret-write:${target}`,
      allows: `change ${target}`,
    }),
  install: (what: "add" | "remove", target: string, allows: string) =>
    make({
      kind: "install",
      say: `install.${what}`,
      title: what === "add" ? `install ${target} on this computer` : `remove ${target} from this computer`,
      target,
      undo: "yes",
      key: `install:${allows}`,
      allows,
    }),
  connect: (id: string, on = false) => {
    // Several offers of ours share one server: its name is then none of theirs.
    const there = ConnectorShop.offers.filter((item) => item.server === id)
    const offer = ConnectorShop.offers.find((item) => item.id === id) ?? (there.length === 1 ? there[0] : undefined)
    const name = offer?.name ?? (on ? spelled(id) : id)
    return make({
      kind: "install",
      say: on ? "install.connector.on" : "install.connector",
      title: `${on ? "switch on" : "add"} the connector ${name}`,
      target: name,
      undo: "yes",
      key: `connect:${id}`,
      allows: `the connector ${name}`,
      always: [],
    })
  },
  system: (what: "admin" | "startup" | "firewall" | "settings", target: string, key: string) =>
    make({
      kind: "system",
      say: `system.${what}`,
      title: {
        admin: "work as an administrator",
        startup: "start something by itself on this computer",
        firewall: "change the firewall or the virus protection",
        settings: "change a setting of this computer",
      }[what],
      target,
      undo: "unknown",
      key: `system:${key}`,
      allows: what === "admin" ? `${target.split(" ")[0]} as an administrator` : target,
    }),
  rules: (target: string) =>
    make({
      kind: "rules",
      say: "rules",
      title: "change what it may do itself",
      target,
      undo: "yes",
      key: `rules:${target}`,
      allows: target,
      always: [],
    }),
  server: (host: string, level: Guard.Level, user: string | undefined, allows: string) =>
    make({
      kind: "server",
      say: "server",
      title: `go into ${host}, another computer`,
      target: host,
      undo: level === "look" ? "yes" : "unknown",
      key: `server:${host.toLowerCase()}`,
      allows,
      level,
      ...(user === undefined ? {} : { user }),
      always: ["server"],
    }),
  change: (say: "file" | "command" | "tool", target: string, key: string, allows: string) =>
    make({
      kind: "change",
      say: `change.${say}`,
      title: { file: `change ${target}`, command: "run a command that changes something", tool: `use ${target}` }[say],
      target,
      undo: "unknown",
      key: `change:${key}`,
      allows,
    }),
  /**
   * A setting of OpenRho itself, such as the main model: a big thing, but never allowed for good. Its sentence is the
   * one a change uses, "change <what>", so a client that knows that sentence says it without another key.
   */
  setting: (name: string, change: string) =>
    make({
      kind: "system",
      say: "change.file",
      title: `change ${change}`,
      target: change,
      undo: "yes",
      // A yes for this chat is a yes to this very change; the next value is asked for again.
      key: `setting:${name}:${change}`,
      allows: `change ${change}`,
      always: [],
    }),
  connector: (server: string, tool: string, what: "write" | "send" | "delete" | "unmarked") =>
    make({
      kind: "connector",
      say: `connector.${what}`,
      title: {
        write: `change something in ${server}`,
        send: `send something with ${server}`,
        delete: `delete something in ${server}`,
        unmarked: `use ${server}: ${tool}`,
      }[what],
      target: server,
      undo: what === "write" || what === "unmarked" ? "unknown" : "no",
      key: `tool:${server}:${tool}`,
      allows: `${server}: ${tool}`,
      // Sending and deleting are allowed tool by tool, everything else for the whole connector.
      always: what === "send" || what === "delete" ? ["everywhere"] : ["connector", "everywhere"],
    }),
  /** A job big enough to say what it will use first: helpers, paid pieces, a price, and the purse that pays. */
  big: (input: {
    readonly title: string
    readonly big: Guard.Big
    readonly key: string
    readonly allows: string
    readonly count?: number
  }) =>
    make({
      kind: "big",
      say: "big",
      title: input.title,
      undo: "no",
      key: `big:${input.key}`,
      allows: input.allows,
      always: [],
      big: input.big,
      ...(input.count === undefined ? {} : { count: input.count }),
    }),
  /** The same finding, met inside a file that is run: a yes holds for this very text of the file, not for its next one. */
  inside: (item: Finding, file: string, text: string): Finding =>
    item.key.includes("#")
      ? item
      : { ...item, key: `${item.key}#${file}:${hash(text)}`, allows: short(`${file}, as it is now: ${item.allows}`) },
  unique: (items: readonly Finding[]) => {
    const order: Guard.Kind[] = [
      "big",
      "wipe",
      "hidden",
      "money",
      "rules",
      "server",
      "secret",
      "send",
      "publish",
      "delete",
      "system",
      "install",
      "overwrite",
      "connector",
      "change",
    ]
    return Array.from(new Map(items.map((item) => [`${item.key}:${item.level ?? ""}`, item])).values()).sort(
      (left, right) => order.indexOf(left.kind) - order.indexOf(right.kind),
    )
  },
}
