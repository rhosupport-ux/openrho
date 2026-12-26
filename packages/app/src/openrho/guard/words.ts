import type { FormInfo, PermissionRequest } from "@openrho/client/promise"
import type { Guard } from "@openrho/schema/guard"
import { Option, Schema } from "effect"
import type { GlyphName } from "../glyphs"
import { connectorName, spelled } from "../market/yours"
import type { T } from "../use-t"

/* oxlint-disable anti-slop/no-runtime-typeof -- the card reads a permission's metadata and a connector's input as the JSON they are */

/** The sentences the card knows. A finding with another name brings its English words along. */
export const SAYS = [
  "wipe",
  "delete.folder",
  "delete.many",
  "delete.outside",
  "delete.here",
  "delete.work",
  "overwrite",
  "overwrite.here",
  "send.mail",
  "send.web",
  "send.github",
  "send.connector",
  "publish.main",
  "publish.force",
  "publish.branch",
  "publish.package",
  "publish.site",
  "publish.page",
  "money",
  "secret.read",
  "secret.write",
  "install.add",
  "install.remove",
  "install.connector",
  "install.connector.on",
  "system.admin",
  "system.startup",
  "system.firewall",
  "system.settings",
  "rules",
  "account.key",
  "account.key.revoke",
  "account.checkout",
  "account.deskrho",
  "account.deskrho.open",
  "account.remote",
  "account.remove",
  "account.computer",
  "account.move",
  "account.move.keys",
  "server",
  "server.admin",
  "hidden",
  "change.file",
  "change.command",
  "change.tool",
  "connector.write",
  "connector.send",
  "connector.delete",
  "connector.unmarked",
  "big",
] as const

const KNOWN = new Set<string>(SAYS)

export const GLYPH: Record<string, GlyphName> = {
  delete: "trash",
  wipe: "trash",
  overwrite: "edit",
  change: "edit",
  send: "out",
  publish: "out",
  money: "lock",
  secret: "key",
  install: "plus",
  system: "gear",
  rules: "lock",
  server: "laptop",
  connector: "out",
  hidden: "eye",
  big: "play",
}

/** The last part of a path; anything else as it is. */
export const lastName = (target: string) =>
  target
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .at(-1) || target

/** What a finding says it does, as far as the words need: the record keeps this much and no more. */
type Said = Pick<Guard.Finding, "say" | "kind" | "target" | "title"> & { readonly user?: string }

/** What it wants to do, as the end of "Rho wants to …". */
export function wants(t: T, item: Said, computer?: string) {
  const say =
    item.say === "server" && item.user && /^(?:root|administrator)$/i.test(item.user) ? "server.admin" : item.say

  if (!KNOWN.has(say)) return item.title

  // A script on the spot can send to a place that only stands in it when it runs.
  if (say === "send.web" && !item.target) return t("openrho.guard.say.send.web.unknown")

  // A connector goes by the name its row in the Marketplace has.
  if (item.kind === "connector" && item.target)
    return t(`openrho.guard.say.${say}`, { what: connectorName(item.target) })

  const path = item.kind === "delete" || item.kind === "wipe" || item.kind === "overwrite" || item.kind === "change"

  return t(`openrho.guard.say.${say}`, {
    // The record drops a target that was a command's words: the sentence still ends.
    what: item.target ? (path ? lastName(item.target) : item.target) : t("openrho.guard.something"),
    computer: computer ?? t("openrho.guard.thisComputer"),
  })
}

const connector = Schema.decodeUnknownOption(Schema.Struct({ server: Schema.String, tool: Schema.String }))

/** A tool a rule asks about: a connector's by the names its row and a person use, another by its own. */
export function wantsTool(t: T, request: Pick<PermissionRequest, "action" | "metadata">) {
  const from = Option.getOrUndefined(connector(request.metadata?.connector))

  // An agent's first ring: said as what happens to the person, not as a tool's name.
  if (request.action === "call") return t("openrho.guard.callYou")

  if (request.action === "chat") return t("openrho.guard.otherChat")

  if (!from) return t("openrho.guard.useTool", { tool: request.action })

  return t("openrho.guard.useConnector", {
    connector: connectorName(from.server),
    tool: spelled(from.tool).toLocaleLowerCase(),
  })
}

/** Who asks when it is not the agent: a connector's live panel in the chat. */
export function panelName(t: T, metadata: PermissionRequest["metadata"]) {
  const from = metadata?.app === true ? Option.getOrUndefined(connector(metadata.connector)) : undefined

  return from && t("openrho.guard.panel", { connector: connectorName(from.server) })
}

/** The connector and the one tool of it that a finding is about, whose key reads `tool:<server>:<tool>`. */
export function withTool(item: Pick<Guard.Finding, "key" | "target">) {
  const server = item.target ?? ""
  const start = `tool:${server}:`
  const tool = item.key.startsWith(start) ? item.key.slice(start.length).split("#")[0] : ""

  return tool ? `${connectorName(server)}: ${spelled(tool).toLocaleLowerCase()}` : connectorName(server)
}

const asking = Schema.decodeUnknownOption(Schema.Struct({ server: Schema.String, asker: Schema.String }))

/** Who asks on a connector's form and for which of its tools; any other form keeps the title it came with. */
export function formTitle(t: T, form: Pick<FormInfo, "title" | "metadata">) {
  const from = Option.getOrUndefined(asking(form.metadata))

  if (!from) return form.title

  return t("openrho.guard.form", {
    connector: connectorName(from.server),
    tool: spelled(from.asker).toLocaleLowerCase(),
  })
}

/** The path as a person says it: under the chat's folder by the folder's own name. */
export function place(target: string, folder: string) {
  const root = folder.replace(/[\\/]+$/, "")

  if (target === root) return lastName(root)

  if (!target.startsWith(root)) return target
  const rest = target.slice(root.length)

  return /^[\\/]/.test(rest) ? lastName(root) + rest : target
}

const PATHS = new Set(["delete", "wipe", "overwrite"])

/** `computer` is the name of the one the chat runs on, when that is not this one. */
export function whereItIs(t: T, question: Guard.Question, computer?: string) {
  const item = question.findings[0]

  if (item?.say === "publish.page") return t("openrho.guard.page")

  if (item?.kind === "publish" && item.say !== "publish.package")
    return t("openrho.guard.project", { name: lastName(question.folder) })

  if (!item?.target || !PATHS.has(item.kind)) return undefined
  const where = t("openrho.guard.here", {
    place: place(item.target, question.folder),
    computer: computer ?? t("openrho.guard.thisComputer"),
  })

  return item.count === undefined ? where : `${where}. ${t.count("openrho.guard.files", item.count)}`
}

/** Whether it can be taken back, for what is certain. */
export function undo(t: T, item: Guard.Finding) {
  if (item.undo === "unknown") return undefined

  if (item.say === "publish.main") return { text: t("openrho.guard.undo.main"), no: false }

  if (item.kind === "server") return undefined

  if (item.undo === "yes") return { text: t("openrho.guard.undo.yes"), no: false }

  if (item.kind === "delete" || item.kind === "wipe") return { text: t("openrho.guard.undo.delete"), no: true }

  if (item.kind === "send" || item.say === "connector.send") return { text: t("openrho.guard.undo.send"), no: true }

  return { text: t("openrho.guard.undo.no"), no: true }
}

const ROWS = [
  ["to", ["to", "recipient", "recipients", "email", "channel"]],
  ["about", ["subject", "title"]],
  ["says", ["body", "message", "text", "content"]],
] as const

/** What a connector would send, out of the fields it was given: to whom, about what, and the words. */
export function letter(input: unknown) {
  if (typeof input !== "object" || input === null) return []
  const fields = new Map(Object.entries(input).map(([key, value]) => [key.toLowerCase(), value]))

  return ROWS.flatMap(([row, names]) => {
    const value = names.map((name) => fields.get(name)).find((item) => item !== undefined && item !== "")

    if (value === undefined) return []
    const text = Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : JSON.stringify(value)

    return [{ row, text }]
  })
}

/**
 * What the card shows as code: the command it names, the script, the call's own words, or the URL a script asks for.
 * A question without a command used to show nothing at all, so the route a script called was nowhere on the card.
 */
export function shownCode(
  question: Guard.Question | undefined,
  request: Pick<PermissionRequest, "resources" | "metadata">,
) {
  if (question?.command) return question.command

  // The script an automation runs later: nobody sees it again.
  if (typeof request.metadata?.code === "string") return request.metadata.code
  const input = request.metadata?.input

  // What the rows above already say is not said twice. A payment keeps every field: the rows name no amount.
  const told = question?.findings[0]?.kind === "connector" && letter(input).length > 0

  if (input && typeof input === "object" && Object.keys(input).length > 0 && !told)
    return Object.entries(input)
      .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join("\n")

  if (question && typeof request.metadata?.url === "string") return request.metadata.url

  // "*" is the whole tool, which the title names.
  const resources = request.resources.filter((item) => item !== "*")

  return question || !resources.length ? undefined : resources.join("\n")
}
