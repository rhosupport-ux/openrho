import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ForbiddenError } from "../errors.js"

const State = Schema.Struct({ enabled: Schema.Boolean })

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.sharing.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** The switch for other agents on this computer that use OpenRho through its MCP server (cli/src/steer). */
export const SharingGroup = HttpApiGroup.make("server.sharing")
  .add(
    HttpApiEndpoint.get("sharing.get", "/api/experimental/sharing", {
      success: State,
      error: ForbiddenError,
    }).annotateMerge(about("get", "Read sharing", "Whether other agents on this computer may use OpenRho.")),
  )
  .add(
    HttpApiEndpoint.patch("sharing.update", "/api/experimental/sharing", {
      payload: State,
      success: State,
      error: ForbiddenError,
    }).annotateMerge(
      about(
        "update",
        "Turn sharing on or off",
        "While off, the MCP server refuses every call. Only this computer can change it.",
      ),
    ),
  )
