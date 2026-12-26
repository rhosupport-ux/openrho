export * as EnvSecret from "./env-secret.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { ascending } from "./identifier.js"
import { ProjectID } from "./project-id.js"
import { NonNegativeInt, optional, statics } from "./schema.js"

const NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/

export const ID = Schema.String.check(Schema.isStartingWith("sec_")).pipe(
  Schema.brand("EnvSecret.ID"),
  Schema.annotate({ identifier: "EnvSecret.ID" }),
  statics((schema) => ({ create: () => schema.make("sec_" + ascending()) })),
)
export type ID = typeof ID.Type

export const Name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(128),
  Schema.isPattern(NAME_PATTERN),
).pipe(
  Schema.brand("EnvSecret.Name"),
  Schema.annotate({
    identifier: "EnvSecret.Name",
    description: "POSIX-style uppercase environment variable name (e.g. ELEVENLABS_API_KEY).",
  }),
)
export type Name = typeof Name.Type

/**
 * A value that came out of a chat's text. No program reads a name like this by itself, so a pasted address never takes
 * the place of one the project uses; a command gets the value only when it names it.
 */
export const PASTED = "PASTED_"

export const pasted = (name: string) => (name.startsWith(PASTED) ? name : `${PASTED}${name.slice(0, 110)}`)

export const Scope = Schema.Literals(["global", "project"]).annotate({ identifier: "EnvSecret.Scope" })
export type Scope = typeof Scope.Type

/** Write-only metadata view of a stored environment secret. Never includes the secret value. */
export interface Summary extends Schema.Schema.Type<typeof Summary> {}
export const Summary = Schema.Struct({
  id: ID,
  name: Name,
  scope: Scope,
  projectID: optional(ProjectID),
  timeCreated: NonNegativeInt,
  timeUpdated: NonNegativeInt,
}).annotate({ identifier: "EnvSecret.Summary" })

const SecretValue = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(65536), Schema.isPattern(/^[^\0]+$/))

export interface SetInput extends Schema.Schema.Type<typeof SetInput> {}
export const SetInput = Schema.Struct({
  name: Name,
  value: SecretValue,
  scope: Scope,
  projectID: optional(ProjectID),
  unique: optional(
    Schema.Boolean.annotate({
      description:
        "For a value pasted into a chat. It gets a name of its own, PASTED_ and the name asked for, and only a command that names it gets the value. Never overwrites: a value that is kept already answers with its own entry, and a name that is taken gets the next free number.",
    }),
  ),
}).annotate({ identifier: "EnvSecret.SetInput" })

export interface RemoveInput extends Schema.Schema.Type<typeof RemoveInput> {}
export const RemoveInput = Schema.Struct({
  name: Name,
  scope: Scope,
  projectID: optional(ProjectID),
}).annotate({ identifier: "EnvSecret.RemoveInput" })

const Updated = ephemeral({
  type: "env_secret.updated",
  schema: {
    name: Name,
    scope: Scope,
    projectID: optional(ProjectID),
  },
})

export const Event = {
  Updated,
  Definitions: inventory(Updated),
}
