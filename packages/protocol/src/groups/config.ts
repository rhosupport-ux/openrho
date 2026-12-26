import { Addon } from "@openrho/schema/addon"
import { Config } from "@openrho/schema/config"
import { ConfigShell } from "@openrho/schema/config/shell"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError, ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

export const ConfigGroup = HttpApiGroup.make("server.config")
  .add(
    HttpApiEndpoint.get("config.get", "/api/config", {
      query: LocationQuery,
      success: Schema.Array(Config.Entry),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "config.get",
          summary: "Get configuration",
          description:
            "Return configuration documents and discovery sources for the requested location, from lowest to highest priority.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("config.problems", "/api/experimental/config/problems", {
      query: LocationQuery,
      success: Schema.Array(Config.Problem),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.config.problems",
          summary: "List settings files that could not be read",
          description:
            "Settings files with a mistake in them, by path and the line of the first mistake. OpenRho starts without them and the other files still apply. Never any of the file's text. Experimental: may change without compatibility guarantees.",
          transform: (operation) => ({ ...operation, tags: ["experimental"] }),
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("config.shells", "/api/config/shell", {
      success: Schema.Array(ConfigShell.Option),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "config.shells",
        summary: "List available shells",
        description: "Return shells available to terminal and agent execution.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("config.update", "/api/experimental/config", {
      payload: Config.Patch,
      success: HttpApiSchema.NoContent,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.update",
        summary: "Update global configuration",
        description: "Patch supported fields in the highest-precedence global configuration document.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("config.takeOut", "/api/experimental/config/take-out", {
      query: LocationQuery,
      payload: Config.TakeOut,
      success: Config.TakenOut,
      error: [ForbiddenError, InvalidRequestError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.config.takeOut",
          summary: "Take an entry out of a settings file",
          description:
            "Take one provider, connector or plugin out of any settings file that applies here, and keep the file as it was beside it. Only for the computer itself, never a paired device.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("config.found", "/api/experimental/config/found", {
      success: Schema.Array(Config.FoundProvider),
      error: [ForbiddenError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.found",
        summary: "List providers found on this computer",
        description:
          "Providers in the settings of another program and keys in the environment, by name and never with a key. Only for the computer itself, never a paired device.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("config.bring", "/api/experimental/config/bring", {
      payload: Config.Bring,
      success: HttpApiSchema.NoContent,
      error: [ForbiddenError, InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.bring",
        summary: "Use a provider found on this computer",
        description:
          "Copy one provider out of another program's settings into the global settings file, and its key into the key store. The other program's files stay as they are. Only for the computer itself, never a paired device.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("config.save", "/api/experimental/config/save", {
      payload: Schema.Struct({ entry: Config.Save }),
      success: HttpApiSchema.NoContent,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.save",
        summary: "Save a connector or plugin of your own",
        description:
          "Write one connector or plugin to the global settings file, replacing its entry. Only for the computer itself, never a paired device: it may name a program to run.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("addon.list", "/api/experimental/addon", {
      success: Addon.List,
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.addon.list",
        summary: "List add-ons",
        description: "The add-ons we publish and what this computer has of each.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("addon.install", "/api/experimental/addon/:name/install", {
      params: { name: Schema.String },
      success: Addon.List,
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.addon.install",
        summary: "Get or update an add-on",
        description:
          "Download the published package, check its sha256, unpack it and turn it on. An installed add-on is updated and stays on or off as it was.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("addon.turn", "/api/experimental/addon/:name/turn", {
      params: { name: Schema.String },
      payload: Schema.Struct({ on: Schema.Boolean }),
      success: Addon.List,
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.addon.turn",
        summary: "Turn an add-on on or off",
        description: "Add or take out the add-on in the global plugins. Its files stay.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("addon.remove", "/api/experimental/addon/:name", {
      params: { name: Schema.String },
      success: Addon.List,
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.config.addon.remove",
        summary: "Remove an add-on",
        description: "Take the add-on out of the global plugins and delete its files.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "config", description: "Location-scoped configuration routes." }))
