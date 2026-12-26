export * as SkillOwn from "./own.js"

import path from "node:path"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { isRecord } from "@openrho/util/record"
import { Effect, Schema, Semaphore } from "effect"
import { ConfigMarkdown } from "../config/markdown.js"
import { SkillFile } from "../config/plugin/skill-file.js"
import { SkillScan } from "../config/plugin/skill-scan.js"
import { Plugin } from "../plugin.js"
import { Skill } from "../skill.js"
import { SkillDiscovery } from "./discovery.js"

/** In the header of a skill written in the app: only such a skill may be saved over. */
export const OWN = "openrho/own"

export class NotOwnError extends Schema.TaggedError<NotOwnError>()("SkillOwn.NotOwnError", { skill: Skill.ID }) {}

const lock = Semaphore.makeUnsafe(1)

/** Writes a new skill beside the ones that are there. */
const place = Effect.fnUntraced(function* (draft: Skill.Draft, header: Record<string, unknown>) {
  const fs = yield* FSUtil.Service
  const root = path.join((yield* Global.Service).config, "skills")
  const id = free(slug(draft.name), new Set(yield* fs.readDirectory(root).pipe(Effect.orElseSucceed(() => []))))
  yield* fs.writeWithDirs(path.join(root, id, "SKILL.md"), render(header, draft))
  return Skill.ID.make(id)
})

/** A new skill, made from nothing else, for a tool: tools run where the plugins themselves cannot be reached. */
export const add = Effect.fn("SkillOwn.add")(
  (draft: Pick<Skill.Draft, "name" | "text">) => place(draft, {}),
  (effect) => lock.withPermit(effect),
)

/** Whether the person's skills folder already holds one called this, as the loader reads it. */
export const has = Effect.fn("SkillOwn.has")(function* (name: string) {
  const fs = yield* FSUtil.Service
  const root = path.join((yield* Global.Service).config, "skills")
  // The loader's own walk and parse: a hidden, ignored or malformed file is not a skill, and one at the root or in a
  // nested folder is, named as the loader names it.
  const found = yield* Effect.forEach(yield* SkillScan.scan(root), (file) =>
    fs.readFileStringSafe(file).pipe(
      Effect.orElseSucceed(() => undefined),
      // An empty file is not a skill: the loader skips it before parsing, so this must too.
      Effect.map((text) => (text === undefined || text === "" ? undefined : SkillFile.parse(root, file, text))),
    ),
  )
  return found.some((parsed) => parsed?._tag === "Parsed" && nameKey(parsed.skill.name) === nameKey(name))
})

/** Writes a skill into the person's own skills folder. The folder is watched, so the app lists it by itself. */
export const save = Effect.fn("SkillOwn.save")(
  function* (draft: Skill.Draft) {
    const fs = yield* FSUtil.Service
    const root = path.join((yield* Global.Service).config, "skills")
    const file = (id: string) => path.join(root, id, "SKILL.md")
    const header = Effect.fnUntraced(function* (at: string) {
      return ConfigMarkdown.parseOption((yield* fs.readFileStringSafe(at)) ?? "")?.data ?? {}
    })
    const mine = (data: Record<string, unknown>) => isRecord(data.metadata) && data.metadata[OWN] === true

    if (draft.id !== undefined) {
      const kept = SkillDiscovery.isSafeSegment(draft.id) ? yield* header(file(draft.id)) : {}
      if (!mine(kept)) return yield* new NotOwnError({ skill: draft.id })
      yield* fs.writeWithDirs(file(draft.id), render(kept, draft))
      return { id: draft.id }
    }

    // Right after a start the list is still empty: wait for it, or a copy would say the skill does not exist.
    if (draft.copyOf !== undefined) yield* Plugin.awaitActivation
    const source = draft.copyOf === undefined ? undefined : yield* (yield* Skill.Service).get(draft.copyOf)
    if (draft.copyOf !== undefined && !source) return yield* new Skill.NotFoundError({ skill: draft.copyOf })
    const from = source && path.isAbsolute(source.path) ? path.dirname(source.path) : undefined
    const id = yield* place(draft, from ? yield* header(path.join(from, "SKILL.md")) : {})
    for (const name of from ? yield* fs.readDirectory(from).pipe(Effect.orElseSucceed(() => [])) : []) {
      if (name === "SKILL.md" || !(yield* fs.isFile(path.join(from!, name)))) continue
      yield* fs.copyFile(path.join(from!, name), path.join(root, id, name))
    }
    return { id }
  },
  (effect) => lock.withPermit(effect),
)

function render(kept: Record<string, unknown>, draft: Skill.Draft) {
  const data = {
    ...kept,
    name: draft.name.trim(),
    description: typeof kept.description === "string" ? kept.description : draft.name.trim(),
    metadata: { ...(isRecord(kept.metadata) ? kept.metadata : {}), [OWN]: true },
  }
  return write(data, draft.text)
}

/** Every header value as JSON, which is also YAML, and any key that is not plain: neither can add a line of its own. */
export function write(data: Record<string, unknown>, text: string) {
  const lines = Object.entries(data).map(
    ([key, value]) => `${/^[\w-]+$/.test(key) ? key : JSON.stringify(key)}: ${JSON.stringify(value)}`,
  )
  return `---\n${lines.join("\n")}\n---\n\n${text.trim()}\n`
}

/** A name as skills are compared: slug's normal form, without the cut that makes two long names one. */
function nameKey(name: string) {
  const words = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .match(/[\p{L}\p{N}]+/gu)
  return words?.join("-") ?? ""
}

export function slug(name: string) {
  return nameKey(name).slice(0, 60) || "my-skill"
}

/** A free folder name. A case-insensitive disk finds a folder whatever its case, so a taken folder is never written over. */
export function free(id: string, taken: ReadonlySet<string>) {
  const used = new Set(Array.from(taken, (name) => name.toLowerCase()))
  let next = id
  for (let count = 2; used.has(next.toLowerCase()); count++) next = `${id}-${count}`
  return next
}
