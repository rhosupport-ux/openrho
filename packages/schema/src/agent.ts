export * as Agent from "./agent.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"
import { Model } from "./model.js"
import { Permission } from "./permission.js"
import { Provider } from "./provider.js"
import { PositiveInt, statics } from "./schema.js"

const Updated = ephemeral({ type: "agent.updated", schema: {} })

export const ID = Schema.String.pipe(Schema.brand("Agent.ID"), Schema.annotate({ identifier: "Agent.ID" }))
export type ID = typeof ID.Type

export const Name = Schema.String.pipe(Schema.brand("Agent.Name"))
export type Name = typeof Name.Type

export const Color = Schema.String.annotate({ identifier: "Agent.Color" })
export type Color = typeof Color.Type

/** A voice known by the selected speech engine, or an explicit on-device Pocket voice. */
export const Voice = Schema.Union([
  Schema.NonEmptyString,
  Schema.Struct({ engine: Schema.NonEmptyString, name: Schema.NonEmptyString }),
]).annotate({ identifier: "Agent.Voice" })
export type Voice = typeof Voice.Type

/** The person's own picture for an agent: a small one, carried in the agent's file so every screen shows the same. */
export const Picture = Schema.String.check(
  Schema.isPattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u),
  Schema.isMaxLength(200_000),
).annotate({ identifier: "Agent.Picture" })
export type Picture = typeof Picture.Type

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID,
  name: Name,
  model: Model.Ref.pipe(optional),
  request: Provider.Request,
  system: Schema.String.pipe(optional),
  /**
   * Added to the default prompt while the agent is selected, without replacing it like `system`. A string is
   * introduced as this agent's instructions, and core tells the model when they stop applying. `{ selected, unselected }`
   * sends both texts exactly as written: `selected` while the agent is selected, `unselected` once when the session
   * switches away.
   */
  instructions: Schema.Union([
    Schema.String,
    Schema.Struct({ selected: Schema.String, unselected: Schema.String }),
  ]).pipe(optional),
  description: Schema.String.pipe(optional),
  mode: Schema.Literals(["subagent", "primary", "all"]),
  hidden: Schema.Boolean,
  color: Color.pipe(optional),
  picture: Picture.pipe(optional),
  voice: Voice.pipe(optional).annotate({ description: "The voice that reads this agent's answers aloud." }),
  steps: PositiveInt.pipe(optional),
  permissions: Permission.Ruleset,
})
  .annotate({ identifier: "Agent.Info" })
  .pipe(
    statics(() => ({
      default: (id: ID) =>
        ({
          id,
          name: Name.make(id),
          request: { settings: {}, headers: {}, body: {} },
          mode: "primary",
          hidden: false,
          permissions: [
            { action: "*", resource: "*", effect: "allow" },
            { action: "read", resource: "*.env", effect: "ask" },
            { action: "read", resource: "*.env.*", effect: "ask" },
            { action: "read", resource: "*.env.example", effect: "allow" },
          ],
        }) satisfies Info,
    })),
  )

export interface Draft extends Schema.Schema.Type<typeof Draft> {}
export const Draft = Schema.Struct({
  id: ID.pipe(optional).annotate({
    description: "One of the person's own agents, to change it. Left out for a new one.",
  }),
  name: Schema.String.check(Schema.isPattern(/^(?=.*\S)[^\n]{1,80}$/u)),
  description: Schema.String,
  instructions: Schema.String,
  model: Schema.String.check(Schema.isPattern(/^[^/#]+\/[^#]+(?:#[^#]+)?$/u))
    .pipe(optional)
    .annotate({ description: 'A model written "providerID/modelID" or "providerID/modelID#variant".' }),
  folders: Schema.Array(Schema.Struct({ path: Schema.NonEmptyString, change: Schema.Boolean })).annotate({
    description: "Folders it may use without asking. Without `change` it never changes a file there.",
  }),
  may: Schema.Struct({ change: Schema.Boolean, run: Schema.Boolean, web: Schema.Boolean }).annotate({
    description: "What it does without asking: change files, run commands, use the web.",
  }),
  skills: Schema.Array(Schema.String.check(Schema.isPattern(/^[^\s,]+$/u))),
}).annotate({ identifier: "Agent.Draft" })

export const Event = {
  Updated,
  Definitions: inventory(Updated),
}
