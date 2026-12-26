export * as SkillFile from "./skill-file.js"

import path from "path"
import { oldAutoinvoke } from "@openrho/util/legacy-name"
import { isRecord } from "@openrho/util/record"
import { Result, Schema, type SchemaIssue, SchemaParser } from "effect"
import { ConfigMarkdown } from "../markdown.js"
import { AbsolutePath } from "../../schema.js"
import { Agent } from "@openrho/schema/agent"
import { Skill as SkillSchema } from "@openrho/schema/skill"
import { Skill } from "../../skill.js"

const Frontmatter = Schema.Struct({
  name: Schema.String.pipe(Schema.optional),
  description: Schema.String.pipe(Schema.optional),
  voice: Agent.Voice.pipe(Schema.optional),
  metadata: Schema.Unknown.pipe(Schema.optional),
  triggers: Schema.Unknown.pipe(Schema.optional),
  od: Schema.Unknown.pipe(Schema.optional),
  "disable-model-invocation": Schema.Unknown.pipe(Schema.optional),
})
const decodeFrontmatter = SchemaParser.decodeUnknownResult(Frontmatter)

export type ParseResult =
  | { readonly _tag: "Parsed"; readonly skill: Skill.Info }
  | { readonly _tag: "Skipped"; readonly reason: "markdown" }
  | { readonly _tag: "Skipped"; readonly reason: "frontmatter"; readonly issue: SchemaIssue.Issue }

const metadataBoolean = (metadata: unknown, key: string) => {
  if (!isRecord(metadata)) return undefined
  return booleanValue(metadata[key])
}

const booleanValue = (value: unknown) => {
  if (typeof value === "boolean") return value
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : undefined
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  if (["true", "yes", "on", "1"].includes(normalized)) return true
  if (["false", "no", "off", "0"].includes(normalized)) return false
  return undefined
}

const phrases = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []

const isCategory = Schema.is(SkillSchema.Signals.fields.category)

/**
 * Open Design's header fields. A skill that says which kind it is can be chosen for someone. One that only brings the
 * words people say, as many plugins' skills do, is a job; a single word such as "page" is too little to go by there.
 */
const signals = (triggers: unknown, od: unknown): Skill.Signals | undefined => {
  if (od === undefined) {
    const said = phrases(triggers).filter((phrase) => /\S\s+\S/.test(phrase.trim()))
    return said.length === 0 ? undefined : { category: "job", triggers: said, subjects: [], requires: [] }
  }
  if (!isRecord(od)) return undefined
  const category = od.category
  if (!isCategory(category)) return undefined
  return {
    category,
    triggers: phrases(triggers),
    subjects: phrases(od.subjects),
    requires: isRecord(od.craft) ? phrases(od.craft.requires) : [],
  }
}

export function parse(directory: string, filepath: string, content: string): ParseResult {
  const markdown = ConfigMarkdown.parseOption(content)
  if (!markdown) return { _tag: "Skipped", reason: "markdown" }
  const decoded = decodeFrontmatter(markdown.data)
  if (Result.isFailure(decoded)) return { _tag: "Skipped", reason: "frontmatter", issue: decoded.failure }
  const frontmatter = decoded.success
  const id =
    path.dirname(filepath) === directory && path.basename(filepath) !== "SKILL.md"
      ? path.basename(filepath, ".md")
      : path.basename(path.dirname(filepath))
  const openrhoAutoinvoke =
    metadataBoolean(frontmatter.metadata, "openrho/autoinvoke") ?? metadataBoolean(frontmatter.metadata, oldAutoinvoke)
  const disableModelInvocation = booleanValue(frontmatter["disable-model-invocation"])
  const autoinvoke = openrhoAutoinvoke ?? (disableModelInvocation ? false : undefined)
  const wanted = signals(frontmatter.triggers, frontmatter.od)
  return {
    _tag: "Parsed",
    skill: {
      id: Skill.ID.make(id),
      name: Skill.Name.make(frontmatter.name ?? id),
      ...(frontmatter.description === undefined ? {} : { description: frontmatter.description }),
      ...(frontmatter.voice === undefined ? {} : { voice: frontmatter.voice }),
      ...(autoinvoke === undefined ? {} : { autoinvoke }),
      ...(wanted === undefined ? {} : { signals: wanted }),
      ...(isRecord(frontmatter.metadata) && frontmatter.metadata["openrho/own"] === true ? { own: true } : {}),
      ...(isRecord(frontmatter.metadata) && typeof frontmatter.metadata["openrho/from"] === "string"
        ? { from: frontmatter.metadata["openrho/from"] }
        : {}),
      path: AbsolutePath.make(filepath),
      content: markdown.content,
    },
  }
}
