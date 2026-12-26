export * as Skill from "./skill.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional } from "./schema.js"
import { AbsolutePath } from "./schema.js"
import { ephemeral, inventory } from "./event.js"

export const ID = Schema.String.pipe(Schema.brand("Skill.ID"), Schema.annotate({ identifier: "Skill.ID" }))
export type ID = typeof ID.Type

export const Name = Schema.String.pipe(Schema.brand("Skill.Name"), Schema.annotate({ identifier: "Skill.Name" }))
export type Name = typeof Name.Type

export interface DirectorySource extends Schema.Schema.Type<typeof DirectorySource> {}
export const DirectorySource = Schema.Struct({
  type: Schema.tag("directory"),
  path: AbsolutePath,
}).annotate({ identifier: "Skill.DirectorySource" })

export interface UrlSource extends Schema.Schema.Type<typeof UrlSource> {}
export const UrlSource = Schema.Struct({
  type: Schema.tag("url"),
  url: Schema.String,
}).annotate({ identifier: "Skill.UrlSource" })

/** What a skill's header says about when it is wanted. The engine reads these to choose skills from what a person says. */
export interface Signals extends Schema.Schema.Type<typeof Signals> {}
export const Signals = Schema.Struct({
  category: Schema.Literals(["look", "style", "part", "craft", "check", "kind", "job"]).annotate({
    description:
      "A chosen set holds at most one look, one style, a few parts and crafts, and one check. A kind is something other than a website, such as slides: it comes alone, with one look made for it. A job is anything else a person asks for, such as a recording written down: it comes alone. A job with tools of its own, such as 3D printing, brings at most two of the jobs that require it.",
  }),
  triggers: Schema.Array(Schema.String).annotate({ description: "Words people say when they want this skill." }),
  subjects: Schema.Array(Schema.String).annotate({ description: "What a page is about, when no look was named. For a job: the file endings it reads, or, for a job that requires another, words that count only once the chat is about it." }),
  requires: Schema.Array(Schema.String).annotate({
    description:
      "Craft skills this look needs. A look made for a kind names that kind; a kind names the look it has when nothing else fits. A job names the job it belongs to.",
  }),
}).annotate({ identifier: "Skill.Signals" })

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID,
  name: Name,
  description: Schema.String.pipe(optional),
  autoinvoke: Schema.Boolean.pipe(optional),
  voice: Agent.Voice.pipe(optional).annotate({ description: "The voice to use while this skill is active." }),
  signals: Signals.pipe(optional),
  on: Schema.Boolean.pipe(optional).annotate({
    description:
      "In the list of skills: whether the agent may use it here. False when a rule in the settings denies it.",
  }),
  own: Schema.Boolean.pipe(optional).annotate({ description: "Written by the person in the app." }),
  from: Schema.String.pipe(optional).annotate({ description: "The folder or address it was brought in from." }),
  changed: Schema.Finite.pipe(optional).annotate({
    description: "In the list of skills: when its file last changed, in milliseconds since 1970.",
  }),
  path: AbsolutePath,
  content: Schema.String.annotate({
    description: "The SKILL.md body. Empty for a skill whose body loads on demand, such as an MCP skill.",
  }),
}).annotate({ identifier: "Skill.Info" })

/** A skill the person writes in the app. It is kept in their own skills folder. */
export interface Draft extends Schema.Schema.Type<typeof Draft> {}
export const Draft = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^(?=.*\S)[^]{1,80}$/u)),
  text: Schema.String.check(Schema.isPattern(/\S/u)),
  id: ID.pipe(optional).annotate({ description: "A skill saved here before, to save it again." }),
  copyOf: ID.pipe(optional).annotate({ description: "Take the header and the other files of this skill along." }),
}).annotate({ identifier: "Skill.Draft" })

/** What the files of a skill from elsewhere say they would do. Read, not run: it is never a promise that there is no more. */
export interface Check extends Schema.Schema.Type<typeof Check> {}
export const Check = Schema.Struct({
  files: Schema.Finite.annotate({ description: "How many files it has." }),
  programs: Schema.Array(Schema.String).annotate({ description: "The files that can run." }),
  finds: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      say: Schema.String.annotate({
        description: "The guard's name for the sentence, or tells.quiet, tells.over, tells.unseen.",
      }),
      title: Schema.String.annotate({ description: 'In plain English, as the end of "It would …".' }),
      target: Schema.String.pipe(optional),
      file: Schema.String,
    }),
  ).annotate({ description: "What a person would be asked about first." }),
  reaches: Schema.Array(Schema.String).annotate({ description: "The addresses its commands and programs name." }),
  links: Schema.Array(Schema.String).annotate({ description: "The addresses that stand only in its text." }),
  blind: Schema.Boolean.pipe(optional).annotate({
    description: "It uses the internet somewhere without saying which address.",
  }),
  unread: Schema.Array(Schema.String).annotate({ description: "Files that could not be read: too long, or no text." }),
}).annotate({ identifier: "Skill.Check" })

/** Skills in a folder or a repo that are not here yet. */
export interface Found extends Schema.Schema.Type<typeof Found> {}
export const Found = Schema.Struct({
  from: Schema.String,
  owner: Schema.String.annotate({ description: "Who the repo belongs to, as its address says." }).pipe(optional),
  skills: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      name: Schema.String,
      description: Schema.String.pipe(optional),
      license: Schema.String.annotate({
        description: "The licence it names, or that lies beside it or on top of its repo.",
      }).pipe(optional),
      runs: Schema.Boolean.annotate({ description: "It brings programs, or asks to run commands." }),
      check: Check.pipe(optional),
    }),
  ),
  mark: Schema.String.annotate({
    description:
      "Stands for exactly these files. Given along when adding, nothing else is added than what was looked at.",
  }).pipe(optional),
}).annotate({ identifier: "Skill.Found" })

const Updated = ephemeral({ type: "skill.updated", schema: {} })
export const Event = { Updated, Definitions: inventory(Updated) }

export interface EmbeddedSource extends Schema.Schema.Type<typeof EmbeddedSource> {}
export const EmbeddedSource = Schema.Struct({
  type: Schema.tag("embedded"),
  skill: Schema.suspend(() => Info),
}).annotate({ identifier: "Skill.EmbeddedSource" })

export type Source = DirectorySource | UrlSource | EmbeddedSource
export const Source = Object.assign(
  Schema.Union([DirectorySource, UrlSource, EmbeddedSource]).pipe(
    Schema.toTaggedUnion("type"),
    Schema.annotate({ identifier: "Skill.Source" }),
  ),
  {
    equals: (a: Source, b: Source) => {
      if (a.type !== b.type) return false
      if (a.type === "directory" && b.type === "directory") return a.path === b.path
      if (a.type === "url" && b.type === "url") return a.url === b.url
      if (a.type === "embedded" && b.type === "embedded") return a.skill.id === b.skill.id
      return false
    },
    key: (source: Source) =>
      source.type === "directory"
        ? `directory:${source.path}`
        : source.type === "url"
          ? `url:${source.url}`
          : `embedded:${source.skill.id}`,
  },
)
