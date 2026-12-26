export * as AgentOwn from "./own.js"

import path from "node:path"
import { ConfigAgent } from "@openrho/schema/config/agent"
import type { Permission } from "@openrho/schema/permission"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Effect, Schema, Semaphore } from "effect"
import { Agent } from "../agent.js"
import { ConfigMarkdown } from "../config/markdown.js"

/**
 * The person's own agents: one Markdown file each in the `agents` folder of their settings, the same file the terminal
 * app and an editor use. The folder is watched, so the app lists a new one by itself.
 */

export class NotOwnError extends Schema.TaggedError<NotOwnError>()("AgentOwn.NotOwnError", { agentID: Agent.ID }) {}

const lock = Semaphore.makeUnsafe(1)

// What the form can hold. A file with any other key is somebody's own work: it is shown, and changed in an editor.
const known = new Set(Object.keys(ConfigAgent.Info.fields))
const decodeHeader = Schema.decodeUnknownOption(ConfigAgent.Info)

const WEB = ["webfetch", "websearch"] as const
const skillsLine = /\n*Load these skills before you start, with the skill tool: ([^\n]+)\.\s*$/

const file = Effect.fnUntraced(function* (id: string) {
  return path.join((yield* Global.Service).config, "agents", `${id}.md`)
})

const safe = (id: string) => /^[^\\/:*?"<>|]+$/.test(id) && !id.startsWith(".")

const slash = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "")

/** The rules the form writes, in the order they must stand: what comes last wins. */
export function rules(draft: Pick<Agent.Draft, "may" | "folders">): Permission.Ruleset {
  const effect = (allowed: boolean) => (allowed ? "allow" : "ask")

  return [
    { action: "edit", resource: "*", effect: effect(draft.may.change) },
    { action: "shell", resource: "*", effect: effect(draft.may.run) },
    ...WEB.map((action) => ({ action, resource: "*", effect: effect(draft.may.web) }) as const),
    // A folder inside another one comes after it, so its own answer counts.
    ...draft.folders
      .toSorted((left, right) => left.path.length - right.path.length)
      .flatMap((folder): Permission.Rule[] => {
        const inside = `${slash(folder.path)}/*`

        return [
          { action: "external_directory", resource: inside, effect: "allow" },
          { action: "edit", resource: inside, effect: folder.change ? effect(draft.may.change) : "deny" },
        ]
      }),
  ]
}

const same = (left: Permission.Rule, right: Permission.Rule) =>
  left.action === right.action && left.resource === right.resource && left.effect === right.effect

function fromRules(all: Permission.Ruleset): Pick<Agent.Draft, "may" | "folders"> {
  // Without a rule of its own the agent goes by the general settings, where these are allowed.
  const allowed = (action: string) =>
    (all.findLast((rule) => rule.action === action && rule.resource === "*")?.effect ?? "allow") === "allow"
  const folders = all.filter((rule) => rule.action === "external_directory" && rule.effect === "allow")

  return {
    may: { change: allowed("edit"), run: allowed("shell"), web: WEB.every(allowed) },
    folders: folders.flatMap((rule) =>
      rule.resource.endsWith("/*") && rule.resource.length > 2
        ? [
            {
              path: rule.resource.slice(0, -2),
              change: !all.some((item) => same(item, { action: "edit", resource: rule.resource, effect: "deny" })),
            },
          ]
        : [],
    ),
  }
}

const parse = (id: string, text: string | undefined) => {
  const markdown = text ? ConfigMarkdown.parseOption(text) : undefined
  // A `name` in the file is the agent's id for the engine, so one that differs is not this file's agent.
  if (!markdown || (markdown.data.name !== undefined && markdown.data.name !== id)) return undefined
  const { name: _, ...data } = markdown.data
  if (Object.keys(data).some((key) => !known.has(key))) return undefined
  const header = decodeHeader(data)
  if (header._tag === "None") return undefined

  return { data, header: header.value, body: markdown.content.trim() }
}

/** The agent as the form shows it; undefined when it is not one of the person's own. */
export const read = Effect.fn("AgentOwn.read")(function* (id: Agent.ID) {
  if (!safe(id)) return undefined
  const fs = yield* FSUtil.Service
  const found = parse(id, yield* fs.readFileStringSafe(yield* file(id)))
  if (!found) return undefined
  const { model } = found.header
  const skills = skillsLine.exec(`\n${found.body}`)?.[1]?.split(", ") ?? []

  return {
    id,
    name: found.header.title ?? id,
    description: found.header.description ?? "",
    instructions: `\n${found.body}`.replace(skillsLine, "").trim(),
    model: model ? `${model.providerID}/${model.model}${model.variant ? `#${model.variant}` : ""}` : undefined,
    ...fromRules(found.header.permissions ?? []),
    skills,
  } satisfies Agent.Draft
})

/** A header as the file holds it. Every value as JSON, which is also YAML: none can add a line of its own. */
const header = (data: Record<string, unknown>) =>
  Object.entries(data)
    .flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${JSON.stringify(value)}`]))
    .join("\n")

/** Keeps the person's picture in the agent's file, or takes it out; everything else in the file stays. */
export const picture = Effect.fn("AgentOwn.picture")(
  function* (id: Agent.ID, value: string | undefined) {
    const fs = yield* FSUtil.Service
    const found = safe(id) ? parse(id, yield* fs.readFileStringSafe(yield* file(id))) : undefined
    if (!found) return yield* new NotOwnError({ agentID: id })
    yield* fs.writeWithDirs(
      yield* file(id),
      `---\n${header({ ...found.data, picture: value })}\n---\n\n${found.body}\n`,
    )
  },
  (effect) => lock.withPermit(effect),
)

export const save = Effect.fn("AgentOwn.save")(
  function* (draft: Agent.Draft) {
    const fs = yield* FSUtil.Service
    const root = path.dirname(yield* file("x"))
    const kept =
      draft.id === undefined ? undefined : parse(draft.id, yield* fs.readFileStringSafe(yield* file(draft.id)))
    if (draft.id !== undefined && (!safe(draft.id) || !kept)) return yield* new NotOwnError({ agentID: draft.id })
    const taken = new Set([
      ...(yield* fs.readDirectory(root).pipe(Effect.orElseSucceed(() => []))).map((name) => name.replace(/\.md$/, "")),
      ...(yield* (yield* Agent.Service).list()).map((agent) => agent.id),
    ])
    const id = draft.id ?? free(slug(draft.name), taken)
    const before = kept?.header.permissions ?? []
    // Rules written by hand stay, before the form's own.
    const old = rules(fromRules(before))
    const mine = (rule: Permission.Rule) =>
      old.some((item) => same(item, rule)) ||
      ["edit", "shell", ...WEB].some((action) => rule.action === action && rule.resource === "*")
    const data = {
      ...kept?.data,
      title: draft.name.trim(),
      description: draft.description.trim() || undefined,
      mode: kept?.header.mode ?? "all",
      model: draft.model,
      permissions: [...before.filter((rule) => !mine(rule)), ...rules(draft)],
    }
    const skills = draft.skills.length
      ? `\n\nLoad these skills before you start, with the skill tool: ${draft.skills.join(", ")}.`
      : ""
    yield* fs.writeWithDirs(yield* file(id), `---\n${header(data)}\n---\n\n${draft.instructions.trim()}${skills}\n`)

    return { id: Agent.ID.make(id) }
  },
  (effect) => lock.withPermit(effect),
)

export const remove = Effect.fn("AgentOwn.remove")(function* (id: Agent.ID) {
  if (!(yield* read(id))) return yield* new NotOwnError({ agentID: id })
  yield* (yield* FSUtil.Service).remove(yield* file(id))
})

function slug(name: string) {
  const words = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .match(/[\p{L}\p{N}]+/gu)

  return words?.join("-").slice(0, 60) || "my-agent"
}

function free(id: string, taken: ReadonlySet<string>) {
  let next = id
  for (let count = 2; taken.has(next); count++) next = `${id}-${count}`

  return next
}
