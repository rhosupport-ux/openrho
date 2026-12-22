import { Fields, Profile } from "@opencode/schema/rho-profile"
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
const ProfileScope = Schema.NullOr(Account)
const ProfileState = Schema.Struct({ account: ProfileScope, profile: Schema.NullOr(Profile), device: Schema.NullOr(Profile) })
const Revision = Schema.String.check(Schema.isPattern(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu))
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

// This computer as one of the account's computers, for the phone app (core/rho/remote.ts). No token, ever.
const Remote = Schema.Struct({
  enabled: Schema.Boolean,
  // The account removed this computer (from the phone), which turned remote control off.
  removed: Schema.Boolean,
  machine: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  // Whether the relay has this computer dialled in right now; null when the cloud could not say.
  online: Schema.NullOr(Schema.Boolean),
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
    HttpApiEndpoint.get("rhobear.account", "/api/experimental/rhobear/account", {
      success: Schema.NullOr(Schema.Struct({ email: Schema.String })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.account",
        "Get account",
        "Who is signed in to RHOBEAR on this computer. Read from this computer, with no cloud call.",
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
  .add(
    HttpApiEndpoint.get("rhobear.remote.get", "/api/experimental/rhobear/remote", {
      success: Schema.NullOr(Remote),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.get",
        "Get remote control",
        "Whether this computer is reachable from the phone app, as which of the account's computers, and whether it is online.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("rhobear.remote.update", "/api/experimental/rhobear/remote", {
      payload: Schema.Struct({ enabled: Schema.Boolean }),
      success: Schema.NullOr(Remote),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.update",
        "Turn remote control on or off",
        "Off closes this computer's relay socket at once; on connects it again as the same computer.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("rhobear.remote.remove", "/api/experimental/rhobear/remote/machine", {
      success: Schema.NullOr(Schema.Struct({ removed: Schema.Boolean })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.remove",
        "Remove this computer",
        "Remove this computer from the account's computers and turn remote control off; its token stops working.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.profile.get", "/api/experimental/rhobear/profile", {
      success: Schema.NullOr(ProfileState),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(route("experimental.rhobear.profile.get", "Get About you", "Read the current account or device profile.")),
    HttpApiEndpoint.put("rhobear.profile.update", "/api/experimental/rhobear/profile", {
      payload: Schema.Struct({ account: ProfileScope, revision: Schema.NullOr(Revision), fields: Schema.NullOr(Fields) }),
      success: ProfileState,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(route("experimental.rhobear.profile.update", "Save or delete About you", "Apply changes to the current profile revision, or delete it.")),
    HttpApiEndpoint.put("rhobear.profile.discardDevice", "/api/experimental/rhobear/profile/device", {
      payload: Schema.Struct({ revision: Revision }),
      success: Schema.Null,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(route("experimental.rhobear.profile.discardDevice", "Discard device answers", "Remove the signed-out About you answers from this service.")),
  )
  .annotateMerge(OpenApi.annotations({ title: "rhobear", description: "Experimental RHOBEAR account routes." }))
