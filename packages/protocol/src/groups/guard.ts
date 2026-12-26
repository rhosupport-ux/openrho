import { Guard } from "@openrho/schema/guard"
import { Session } from "@openrho/schema/session"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { SessionNotFoundError } from "../errors.js"

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({ identifier: `guard.${name}`, summary, description })

/** How freely agents work, what a person allowed for good, and which other computers people use right now. */
export const GuardGroup = HttpApiGroup.make("server.guard")
  .add(
    HttpApiEndpoint.get("guard.get", "/api/guard", {
      success: Schema.Struct({ state: Guard.State, servers: Schema.Array(Schema.String) }),
    }).annotateMerge(
      about(
        "get",
        "Read the choice for every chat",
        "What holds for chats without a choice of their own, and the servers marked as live.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("guard.choose", "/api/guard", { payload: Guard.Choice, success: Guard.State }).annotateMerge(
      about("choose", "Choose for every chat", "A person's choice. A chat with a choice of its own keeps it."),
    ),
  )
  .add(
    HttpApiEndpoint.get("guard.grants", "/api/guard/grant", {
      success: Schema.Struct({ data: Schema.Array(Guard.Grant) }),
    }).annotateMerge(
      about("grants", "List what is allowed", "Every standing yes, with exactly what it covers and where."),
    ),
  )
  .add(
    HttpApiEndpoint.get("guard.history", "/api/guard/answered", {
      success: Schema.Struct({ data: Schema.Array(Guard.Answered) }),
    }).annotateMerge(
      about(
        "history",
        "List what was asked and answered",
        "The last two hundred questions and what the person said to each, newest first.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("guard.revoke", "/api/guard/grant/:grantID", {
      params: { grantID: Schema.String },
      success: HttpApiSchema.NoContent,
    }).annotateMerge(about("revoke", "Take a yes back", "The next request it covered is asked again.")),
  )
  .add(
    HttpApiEndpoint.delete("guard.revokeAll", "/api/guard/grant", { success: HttpApiSchema.NoContent }).annotateMerge(
      about("revokeAll", "Take every yes back", "Everything is asked again."),
    ),
  )
  .add(
    HttpApiEndpoint.get("guard.folders", "/api/guard/folder", {
      success: Schema.Struct({ data: Schema.Array(Guard.Folder) }),
    }).annotateMerge(
      about(
        "folders",
        "List folders with programs of their own",
        "Folders opened since the start whose own settings start a program or decide where something is sent.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("guard.folder", "/api/guard/folder", {
      payload: Schema.Struct({ folder: Schema.String, mark: Schema.String, yes: Schema.Boolean }),
      success: HttpApiSchema.NoContent,
    }).annotateMerge(
      about(
        "folder",
        "Answer for a folder",
        "A person's yes or no to exactly what `mark` stands for. Until then it does not start.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("guard.server", "/api/guard/server/:host", {
      params: { host: Schema.String },
      payload: Schema.Struct({ live: Schema.Boolean }),
      success: HttpApiSchema.NoContent,
    }).annotateMerge(
      about("server", "Mark a server as live", "Changes on a live server are asked each time, never allowed for good."),
    ),
  )
  .add(
    HttpApiEndpoint.get("guard.chat", "/api/session/:sessionID/guard", {
      params: { sessionID: Session.ID },
      success: Guard.State,
      error: SessionNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "guard.chat",
        summary: "Read a chat's choice",
        description: "What holds in this chat now. A helper has the choice of the chat it works for.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("guard.chooseChat", "/api/session/:sessionID/guard", {
      params: { sessionID: Session.ID },
      payload: Schema.Struct({ choice: Guard.Choice.pipe(Schema.optional) }),
      success: Guard.State,
      error: SessionNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "guard.chooseChat",
        summary: "Choose for a chat",
        description: "A person's choice for this chat only. Without `choice` it follows the one for every chat again.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "guard", description: "What agents may do without asking." }))
