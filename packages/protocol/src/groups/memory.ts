import { Location } from "@openrho/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { FileNotFoundError, InvalidRequestError, ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const Status = Schema.Struct({
  enabled: Schema.Boolean,
  // The private memory folder on this machine and the standing rules file every session start reads.
  folder: Schema.String,
  rules: Schema.String,
})

const Folder = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  // It has a git history of its own.
  repo: Schema.Boolean,
  files: Schema.Int,
  done: Schema.Int,
  readAt: Schema.NullOr(Schema.Finite),
  state: Schema.Literals(["reading", "ready", "missing", "failed"]),
})

const Found = Schema.Struct({
  note: Schema.String,
  kind: Schema.Literals(["chat", "file"]),
  title: Schema.String,
  // The folder the chat ran in, or the name of the added folder.
  project: Schema.String,
  at: Schema.Finite,
  // Found words stand between << and >>.
  excerpt: Schema.String,
})

const Entry = Schema.Struct({
  note: Schema.String,
  title: Schema.String,
  project: Schema.String,
  at: Schema.Finite,
  sessionID: Schema.optional(Schema.String),
  path: Schema.optional(Schema.String),
  // When the last turn in it was said; it goes back with an edit, so what is said meanwhile is kept.
  seen: Schema.optional(Schema.Finite),
  parts: Schema.Array(Schema.Struct({ role: Schema.String, text: Schema.String })),
})

const route = (identifier: string, summary: string, description: string) =>
  OpenApi.annotations({ identifier, summary, description })

/** Local memory: past sessions indexed on this machine, never synced or uploaded. */
export const MemoryGroup = HttpApiGroup.make("server.memory")
  .add(
    HttpApiEndpoint.get("memory.get", "/api/experimental/memory", {
      query: LocationQuery,
      success: Location.response(Status),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route("experimental.memory.get", "Get local memory", "Whether local memory is on, and where it lives."),
      ),
  )
  .add(
    HttpApiEndpoint.patch("memory.update", "/api/experimental/memory", {
      query: LocationQuery,
      payload: Schema.Struct({ enabled: Schema.Boolean }),
      success: Location.response(Status),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.update",
          "Turn local memory on or off",
          "While off, sessions are not indexed or recalled, and the agent does not get the memory tools.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.delete("memory.forget", "/api/experimental/memory/project", {
      query: LocationQuery,
      success: Location.response(Schema.Struct({ erased: Schema.Int })),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.forget",
          "Forget this project",
          "Delete the location's project from local memory. Its earlier sessions are never indexed again.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.get("memory.search", "/api/experimental/memory/search", {
      query: Schema.Struct({
        ...LocationQuery.fields,
        query: Schema.optional(Schema.String),
        limit: Schema.optional(Schema.NumberFromString),
      }),
      success: Location.response(Schema.Array(Found)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.search",
          "Search local memory",
          "Chats and files with the words in them, the best first. Without words: the newest chats.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.get("memory.entry", "/api/experimental/memory/entry", {
      query: Schema.Struct({ ...LocationQuery.fields, note: Schema.String }),
      success: Location.response(Entry),
      error: [ServiceUnavailableError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route("experimental.memory.entry", "Read one memory entry", "One chat or file as local memory keeps it."),
      ),
  )
  .add(
    HttpApiEndpoint.patch("memory.editEntry", "/api/experimental/memory/entry", {
      query: Schema.Struct({ ...LocationQuery.fields, note: Schema.String }),
      payload: Schema.Struct({ text: Schema.String, seen: Schema.Finite }),
      success: Location.response(Entry),
      error: [ServiceUnavailableError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.editEntry",
          "Rewrite one entry",
          "Keep the person's own words for what a chat left in local memory, in place of all up to `seen`. The chat itself stays as it is.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.delete("memory.forgetEntry", "/api/experimental/memory/entry", {
      query: Schema.Struct({
        ...LocationQuery.fields,
        note: Schema.String,
        around: Schema.optional(Schema.Literals(["true", "false"])),
      }),
      success: Location.response(Schema.Struct({ erased: Schema.Int })),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.forgetEntry",
          "Forget one entry",
          "Delete one chat or file from local memory for good. With around=true: its whole project, or its whole folder.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.delete("memory.forgetEverything", "/api/experimental/memory", {
      query: LocationQuery,
      success: Location.response(Status),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.forgetEverything",
          "Forget everything",
          "Delete all chats and folders from local memory. The chats and the folders themselves stay as they are.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.get("memory.folders", "/api/experimental/memory/folder", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Folder)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.folders",
          "List memory folders",
          "The person's own folders and how far they are read.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.post("memory.addFolder", "/api/experimental/memory/folder", {
      query: LocationQuery,
      payload: Schema.Struct({ path: Schema.String }),
      success: Location.response(Schema.Array(Folder)),
      error: [ServiceUnavailableError, InvalidRequestError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.addFolder",
          "Add a memory folder",
          "Read a folder into local memory, or read one again. Nothing is written into it.",
        ),
      ),
  )
  .add(
    HttpApiEndpoint.delete("memory.removeFolder", "/api/experimental/memory/folder", {
      query: Schema.Struct({ ...LocationQuery.fields, path: Schema.String }),
      success: Location.response(Schema.Array(Folder)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        route(
          "experimental.memory.removeFolder",
          "Remove a memory folder",
          "Local memory forgets the folder. The folder itself stays as it is.",
        ),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "memory",
      description: "Experimental local memory routes.",
    }),
  )
