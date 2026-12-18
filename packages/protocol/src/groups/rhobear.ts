import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ForbiddenError, ServiceUnavailableError } from "../errors.js"

const Key = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  createdAt: Schema.String,
  lastUsedAt: Schema.optional(Schema.String),
  app: Schema.Boolean,
})
// A RHOBEAR account as core names it: an opaque id, never its email or session.
const Account = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/u))
const McpUsage = Schema.Struct({
  pack: Schema.optional(
    Schema.Struct({
      label: Schema.String,
      calls: Schema.Number,
      used: Schema.Number,
      left: Schema.Number,
      renews: Schema.Boolean,
    }),
  ),
  periodEnd: Schema.optional(Schema.String),
  tools: Schema.Array(Schema.Struct({ tool: Schema.String, bucket: Schema.String, calls: Schema.Number })),
})
const Server = Schema.Struct({
  id: Schema.String,
  tier: Schema.String,
  status: Schema.String,
  createdAt: Schema.optional(Schema.String),
})

const route = (identifier: string, summary: string, description: string) =>
  OpenApi.annotations({ identifier, summary, description })

/** The RHOBEAR account the desktop panels read. Core makes each call with its stored session; null when signed out. */
export const RhobearGroup = HttpApiGroup.make("server.rhobear")
  .add(
    HttpApiEndpoint.get("rhobear.keys.list", "/api/experimental/rhobear/keys", {
      // `account` is the signed-in account as an opaque id, the one a key's cleanup is bound to.
      // `complete` is false when the cloud sent a key core could not read, so a key missing here may still be live.
      success: Schema.NullOr(Schema.Struct({ account: Account, complete: Schema.Boolean, keys: Schema.Array(Key) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keys.list",
        "List API keys",
        "The RHOBEAR account's API keys, without their secrets.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keys.create", "/api/experimental/rhobear/keys", {
      // The cloud names a key with 1 to 80 characters (cloud/src/inference/keys.mjs).
      // 1 to 80 characters as the cloud allows, and not only spaces: core trims the name before sending it.
      payload: Schema.Struct({
        label: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80), Schema.isPattern(/\S/u)),
      }),
      success: Schema.NullOr(
        Schema.Struct({ id: Schema.String, token: Schema.String, baseUrl: Schema.String, account: Account }),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keys.create",
        "Create API key",
        "Make a RHOBEAR API key. Its secret is in this answer only.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("rhobear.keys.revoke", "/api/experimental/rhobear/keys/:keyID", {
      // A plain id only (letters, digits, _ . : -, never ".."): core puts it in the cloud's URL under the account session.
      params: { keyID: Schema.String.check(Schema.isMaxLength(256), Schema.isPattern(/^(?!.*\.\.)[\w.:-]+$/u)) },
      // A revoke bound to the account that made the key is refused, with no cloud call, while another is signed in.
      query: Schema.Struct({ account: Account.pipe(Schema.optional) }),
      success: Schema.NullOr(Schema.Struct({ revoked: Schema.Boolean, otherAccount: Schema.optional(Schema.Boolean) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keys.revoke",
        "Revoke API key",
        "Revoke a RHOBEAR API key other than the one this app chats with.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.credit", "/api/experimental/rhobear/credit", {
      success: Schema.NullOr(Schema.Struct({ balanceUsd: Schema.Number })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.credit", "Get API credit", "The RHOBEAR account's prepaid API credit."),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.mcp", "/api/experimental/rhobear/mcp", {
      success: Schema.NullOr(McpUsage),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.mcp",
        "Get MCP usage",
        "The RHOBEAR account's MCP pack this period and each tool's calls.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.servers", "/api/experimental/rhobear/servers", {
      success: Schema.NullOr(Schema.Struct({ servers: Schema.Array(Server) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.servers", "List rented servers", "The servers the RHOBEAR account rents."),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "rhobear", description: "Experimental RHOBEAR account routes." }))
