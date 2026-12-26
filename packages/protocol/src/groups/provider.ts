import { Provider } from "@openrho/schema/provider"
import { Location } from "@openrho/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, ProviderNotFoundError, ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

export const ProviderGroup = HttpApiGroup.make("server.provider")
  .add(
    HttpApiEndpoint.get("provider.list", "/api/provider", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Provider.Info)),
      error: ServiceUnavailableError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "provider.list",
          summary: "List providers",
          description: "Retrieve active AI providers so clients can show provider availability and configuration.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("provider.get", "/api/provider/:providerID", {
      params: { providerID: Provider.ID },
      query: LocationQuery,
      success: Location.response(Provider.Info),
      error: [ProviderNotFoundError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "provider.get",
          summary: "Get provider",
          description: "Retrieve a single AI provider so clients can inspect its availability and endpoint settings.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("provider.refused", "/api/experimental/provider/refused", {
      success: Schema.Struct({ data: Schema.Array(Provider.Refusal) }).annotate({
        identifier: "ProviderRefusedResponse",
      }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.provider.refused",
        summary: "List refusing providers",
        description:
          "Providers whose last answer rejected this computer's key or said its account has no credit. They are never picked by default.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("provider.balances", "/api/experimental/provider/balances", {
      query: LocationQuery,
      success: Schema.Struct({ data: Schema.Array(Provider.Balance) }).annotate({
        identifier: "ProviderBalancesResponse",
      }),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.balances",
          summary: "Read key balances and use",
          description:
            "Free readings from each connected provider's own billing address. Missing amounts were not told by the provider. Experimental: may change without compatibility guarantees.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("provider.balanceAgain", "/api/experimental/provider/balance/:providerID", {
      params: { providerID: Provider.ID },
      query: LocationQuery,
      success: Schema.NullOr(Provider.Balance),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.balanceAgain",
          summary: "Check one key balance again",
          description:
            "Force one free balance or usage read for the active key, returning no reading when the provider has no key. Experimental: may change without compatibility guarantees.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("provider.modelsAgain", "/api/experimental/provider/models-again/:providerID", {
      params: { providerID: Provider.ID },
      query: LocationQuery,
      success: HttpApiSchema.NoContent,
      error: ProviderNotFoundError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.modelsAgain",
          summary: "Read a provider's list of models again",
          description:
            "Read the provider's list of models anew, past what is kept from the last read. It answers at once; the list follows with `model.updated`. Experimental: may change without compatibility guarantees.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("provider.oneKey", "/api/experimental/provider/one-key", {
      query: LocationQuery,
      success: Schema.NullOr(Provider.OneKey),
      error: [ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.oneKey",
          summary: "Read which own keys the RHOBEAR account holds",
          description:
            "The providers whose key can go into the RHOBEAR account, which are in, whether this computer has a key for one, and what a call costs. Null while signed out. Nothing is sent.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("provider.oneKeyJoin", "/api/experimental/provider/one-key/:providerID", {
      params: { providerID: Provider.ID },
      query: LocationQuery,
      payload: Schema.Struct({ account: Schema.String }),
      success: Schema.NullOr(
        Schema.Struct({ result: Schema.Literals(["in", "refused", "unproven", "other account", "no key"]) }),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.oneKeyJoin",
          summary: "Put a provider's key into the RHOBEAR account",
          description:
            "Sends the key this computer uses for a provider to the signed-in RHOBEAR account, which proves it with the provider and keeps it encrypted. Only for the person at this computer.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.delete("provider.oneKeyLeave", "/api/experimental/provider/one-key/:providerID", {
      params: { providerID: Provider.ID },
      query: Schema.Struct({ account: Schema.String }),
      success: Schema.NullOr(Schema.Struct({ out: Schema.Boolean })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.provider.oneKeyLeave",
        summary: "Take a provider's key out of the RHOBEAR account",
        description: "The key on this computer stays as it is. Only for the person at this computer.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("provider.ask", "/api/experimental/provider/ask", {
      query: LocationQuery,
      payload: Provider.OwnQuestion,
      success: Provider.OwnAnswer,
      error: [ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.provider.ask",
          summary: "Ask an address for its models",
          description:
            "Whether an OpenAI-compatible address answers, takes the key, and which models it lists. Nothing is saved.",
        }),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "provider",
      description: "Experimental provider routes.",
    }),
  )
