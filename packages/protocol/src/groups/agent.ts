import { Agent } from "@openrho/schema/agent"
import { Location } from "@openrho/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { LocationQuery, locationQueryOpenApi } from "./location.js"
import { AgentNotFoundError } from "../errors.js"

export const AgentGroup = HttpApiGroup.make("server.agent")
  .add(
    HttpApiEndpoint.get("agent.list", "/api/agent", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Agent.Info)),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "agent.list",
          summary: "List agents",
          description: "Retrieve currently registered agents.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("agent.get", "/api/agent/:agentID", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      success: Location.response(Agent.Info),
      error: AgentNotFoundError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "agent.get",
          summary: "Get agent",
          description: "Retrieve a single currently registered agent.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("agent.draft", "/api/experimental/agent/:agentID", {
      params: { agentID: Agent.ID },
      success: Agent.Draft,
      error: AgentNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.agent.draft",
        summary: "Read one of the person's own agents",
        description:
          "The agent's file as a form. Not found for one that came with the app, belongs to a project, or holds more than the form shows.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.save", "/api/experimental/agent", {
      payload: Agent.Draft,
      success: Schema.Struct({ id: Agent.ID }),
      error: AgentNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.agent.save",
        summary: "Save an agent",
        description: "Write an agent into the person's own agents folder, or change one that is there.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("agent.picture", "/api/experimental/agent/:agentID/picture", {
      params: { agentID: Agent.ID },
      payload: Schema.Struct({ picture: Schema.optional(Agent.Picture) }),
      success: HttpApiSchema.NoContent,
      error: AgentNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.agent.picture",
        summary: "Set an agent's picture",
        description: "Keep a small picture in one of the person's own agents. Left out, the picture is taken away.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("agent.remove", "/api/experimental/agent/:agentID", {
      params: { agentID: Agent.ID },
      success: HttpApiSchema.NoContent,
      error: AgentNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.agent.remove",
        summary: "Delete an agent",
        description: "Delete one of the person's own agents. Its chats stay.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "agent" }))
