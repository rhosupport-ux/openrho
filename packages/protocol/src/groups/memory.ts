import { Location } from "@opencode/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const Status = Schema.Struct({
  enabled: Schema.Boolean,
  // The private memory folder on this machine and the standing rules file every session start reads.
  folder: Schema.String,
  rules: Schema.String,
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
  .annotateMerge(
    OpenApi.annotations({
      title: "memory",
      description: "Experimental local memory routes.",
    }),
  )
