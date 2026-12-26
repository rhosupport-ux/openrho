import { Location } from "@openrho/schema/location"
import { Context, Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema, OpenApi } from "effect/http-api"
import { ServiceUnavailableError } from "../errors.js"

export const LocationQuery = Schema.Struct({
  location: Schema.optional(
    Schema.Struct({
      directory: Schema.optional(Schema.String).annotate({ description: "Absolute path of the directory." }),
    }),
  ).annotateKey({
    description:
      "Location to run the request in, sent as location[directory]. Omit to use the server's default location.",
  }),
}).annotate({ identifier: "LocationQuery" })

export const locationQueryOpenApi = OpenApi.annotations({
  transform: (operation) => {
    const parameters = operation.parameters
    if (!Array.isArray(parameters)) return operation
    return {
      ...operation,
      parameters: parameters.map((parameter) =>
        parameter?.name === "location" && parameter?.in === "query"
          ? { ...parameter, style: "deepObject", explode: true }
          : parameter,
      ),
    }
  },
})

// Middleware is applied per endpoint: reload acts on every loaded location and
// must not boot the caller's location first.
export const makeLocationGroup = <LocationId extends HttpApiMiddleware.AnyId, LocationService>(
  locationMiddleware: Context.Key<LocationId, LocationService>,
) =>
  HttpApiGroup.make("server.location")
    .add(
      HttpApiEndpoint.get("location.get", "/api/location", {
        query: LocationQuery,
        success: Location.PublicInfo,
      })
        .middleware(locationMiddleware)
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "location.get",
            summary: "Get location",
            description: "Resolve the requested location or the server default location.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("location.home", "/api/experimental/location/home", {
        success: Schema.Struct({ home: Schema.String }),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.location.home",
          summary: "Get the server user's home folder",
          description:
            "The folder the server user calls home, for places that keep their own folder under it. Experimental: may change without compatibility guarantees.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("location.instructions", "/api/experimental/instructions", {
        query: LocationQuery,
        success: Schema.Struct({ readable: Schema.Boolean, length: Schema.optional(Schema.Finite) }),
      })
        .middleware(locationMiddleware)
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.location.instructions",
            summary: "Whether instruction files can be read",
            description:
              "Whether this location's instruction files could be read. Chats go on without them while they cannot. `length` counts their characters. Experimental: may change without compatibility guarantees.",
            transform: (operation) => ({ ...operation, tags: ["experimental"] }),
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("location.instructionsRetry", "/api/experimental/instructions/retry", {
        query: LocationQuery,
        success: Schema.Struct({ readable: Schema.Boolean }),
      })
        .middleware(locationMiddleware)
        .annotateMerge(locationQueryOpenApi)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.location.instructionsRetry",
            summary: "Read instruction files again",
            description:
              "Reads instruction files that could not be read once more; the next message carries them when it worked. Experimental: may change without compatibility guarantees.",
            transform: (operation) => ({ ...operation, tags: ["experimental"] }),
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("location.reload", "/api/location/reload", {
        success: HttpApiSchema.NoContent,
        error: ServiceUnavailableError,
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "location.reload",
          summary: "Reload configuration",
          description:
            "Shut down and rebuild every loaded location. Pending permissions and forms are cancelled; running sessions continue with fresh services at the next step boundary. Emits location.shutdown for client recovery and responds once all replacement builds settle.",
        }),
      ),
    )
    .annotateMerge(OpenApi.annotations({ title: "location" }))
