import { LocalModel } from "@openrho/schema/local-model"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError } from "../errors.js"

const errors = [ForbiddenError, InvalidRequestError] as const

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.localModel.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** Models that run on this computer: Ollama, LM Studio or OpenRho's own runner. Only the computer itself may ask. */
export const LocalModelGroup = HttpApiGroup.make("server.localModel")
  .add(
    HttpApiEndpoint.get("localModel.get", "/api/experimental/local-model", {
      success: LocalModel.State,
      error: errors,
    }).annotateMerge(
      about("get", "Read local models", "This computer's memory, the programs that run models, and the downloads."),
    ),
  )
  .add(
    HttpApiEndpoint.get("localModel.search", "/api/experimental/local-model/search", {
      query: { query: Schema.optional(Schema.String) },
      success: Schema.Array(LocalModel.Entry),
      error: errors,
    }).annotateMerge(
      about(
        "search",
        "Search Hugging Face",
        "Models to talk with, most used first. Without words: the most used ones.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("localModel.versions", "/api/experimental/local-model/versions", {
      query: { model: Schema.String },
      success: Schema.Array(LocalModel.Version),
      error: errors,
    }).annotateMerge(
      about("versions", "List a model's sizes", "Every size it comes in, and which one to take on this computer."),
    ),
  )
  .add(
    HttpApiEndpoint.post("localModel.start", "/api/experimental/local-model/start", {
      payload: Schema.Struct({ runner: LocalModel.RunnerID }),
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      about("start", "Start a runner", "Answers once it does. OpenRho's own is fetched first when it is not here."),
    ),
  )
  .add(
    HttpApiEndpoint.post("localModel.download", "/api/experimental/local-model/download", {
      payload: LocalModel.Get,
      success: LocalModel.Download,
      error: errors,
    }).annotateMerge(
      about("download", "Get a model", "The chosen runner fetches it. Read the state to see how far it is."),
    ),
  )
  .add(
    HttpApiEndpoint.post("localModel.stop", "/api/experimental/local-model/stop", {
      payload: Schema.Struct({ id: Schema.String }),
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      about("stop", "Stop a download", "Or take one that ended off the list. What Ollama has stays for the next try."),
    ),
  )
  .add(
    HttpApiEndpoint.post("localModel.quit", "/api/experimental/local-model/quit", {
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(about("quit", "Stop OpenRho's runner", "It stays stopped until it is started again.")),
  )
  .add(
    HttpApiEndpoint.post("localModel.add", "/api/experimental/local-model/add", {
      payload: Schema.Struct({ path: Schema.String }),
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(about("add", "Add a model file", "A .gguf file of one's own, for OpenRho's runner.")),
  )
  .add(
    HttpApiEndpoint.post("localModel.remove", "/api/experimental/local-model/remove", {
      payload: Schema.Struct({ model: Schema.String }),
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      about("remove", "Take a model away", "From OpenRho's runner. A file it downloaded is deleted with it."),
    ),
  )
