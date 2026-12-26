import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, UnauthorizedError } from "../errors.js"

export const ServerInfo = Schema.Struct({
  version: Schema.String,
  // 0 means the runtime has no OS process identity (e.g. workerd).
  pid: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  // The machine's name, absent where the runtime has none (e.g. workerd).
  hostname: Schema.optional(Schema.String),
  urls: Schema.Array(Schema.String),
  // The clients attached now, by their open event streams. Absent from servers that predate it.
  clients: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  // Said to a phone that reaches only the chats let in one by one (`/remote-control`). Absent: the whole computer.
  reach: Schema.optional(Schema.Literal("chats")),
  paths: Schema.Struct({
    tmp: Schema.String,
  }),
  // How the computer the server runs on is doing, read at this ask. Absent from servers that predate it.
  health: Schema.optional(
    Schema.Struct({
      cpu: Schema.Struct({
        cores: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
        // 0 to 1, since the ask before. Absent on the first ask and after a minute without one.
        busy: Schema.optional(Schema.Finite),
      }),
      // In bytes.
      memory: Schema.Struct({ total: Schema.Finite, free: Schema.Finite }),
      disk: Schema.optional(Schema.Struct({ total: Schema.Finite, free: Schema.Finite })),
    }),
  ),
  // Optional at every level so clients still decode servers that predate a capability.
  capabilities: Schema.optional(
    Schema.Struct({
      persistentPty: Schema.optional(Schema.Boolean),
    }),
  ),
}).annotate({ identifier: "ServerInfo" })
export type ServerInfo = typeof ServerInfo.Type

export const ServiceRelease = Schema.Struct({ released: Schema.Boolean }).annotate({ identifier: "ServiceRelease" })

// The key the starter handed the service at start; the password or a paired token is not enough to end it.
export const ServiceReleaseRequest = Schema.Struct({ key: Schema.String }).annotate({
  identifier: "ServiceReleaseRequest",
})

export const PairingCode = Schema.Struct({
  code: Schema.String,
  expires_in: Schema.Int,
}).annotate({ identifier: "PairingCode" })
export type PairingCode = typeof PairingCode.Type

export const PairingSession = Schema.Struct({
  token: Schema.String,
}).annotate({ identifier: "PairingSession" })
export type PairingSession = typeof PairingSession.Type

export const PairedDevices = Schema.Struct({
  devices: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      // What kind of device it says it is, such as "iPhone 16 Pro" or "Chrome on Windows"; absent until it said so.
      model: Schema.optional(Schema.String),
      // It used the server within the last minute and a half.
      here: Schema.optional(Schema.Boolean),
      // Whether it may use this computer's terminals. Absent where that is not its own to have.
      terminals: Schema.optional(Schema.Boolean),
      // In milliseconds. `used` is absent until the device has used the server.
      time: Schema.Struct({ paired: Schema.Number, used: Schema.optional(Schema.Number) }),
    }),
  ),
  // The devices paired before each had an access of its own, as one. Absent once they are removed.
  older: Schema.optional(
    Schema.Struct({ used: Schema.optional(Schema.Number), terminals: Schema.optional(Schema.Boolean) }),
  ),
}).annotate({ identifier: "PairedDevices" })
export type PairedDevices = typeof PairedDevices.Type

/** Removes every device `PairedDevices.older` stands for. */
export const PAIRED_OLDER_ID = "older"

/** How an app may name its device when it redeems a code, percent-encoded. */
/** The device's model, percent-encoded like the name. Sent with any request; the list keeps the last one. */
export const PAIRING_MODEL_HEADER = "x-openrho-device-model"
export const PAIRING_NAME_HEADER = "x-opencode-device-name"

export const PAIRING_CONNECT_PATH = "/auth/connect/:code"

const PAIRING_CONNECT_URL = /^\/auth\/connect\/[^/]+$/

export function isPairingConnectURL(url: URL) {
  return PAIRING_CONNECT_URL.test(url.pathname)
}

export const ServerGroup = HttpApiGroup.make("server.server")
  .add(
    HttpApiEndpoint.get("server.info", "/api/info", {
      success: ServerInfo,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.info",
        summary: "Get server info",
        description: "Return the server identity, connection URLs, paths, and readiness status.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("server.release", "/api/service/release", {
      payload: ServiceReleaseRequest,
      success: ServiceRelease,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.release",
        summary: "Release the background service",
        description:
          "Sent by the program that started the background service when it quits, with the key it handed the service at start: the service ends once no client is attached and no session or automation is running. `released` is false for a server that is not a background service, or a key that is not its starter's; either leaves it running.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("server.pair", "/api/pair", {
      success: PairingCode,
      error: ForbiddenError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.pair",
        summary: "Create pairing code",
        description: "Create a short-lived, single-use code for a /auth/connect/:code pairing link.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("server.paired", "/api/pair", {
      success: PairedDevices,
      error: ForbiddenError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.paired",
        summary: "List paired devices",
        description: "List the phones and browsers paired with this server. Paired devices may not read it.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("server.pairedTerminals", "/api/pair/:deviceID/terminals", {
      params: { deviceID: Schema.String },
      payload: Schema.Struct({ on: Schema.Boolean }),
      success: HttpApiSchema.NoContent,
      error: ForbiddenError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.pairedTerminals",
        summary: "Turn terminals on or off for a paired device",
        description:
          "On at first. Off shuts every terminal route for this phone; it does not stop it from asking the agent to run a command. Paired devices may not change it.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("server.unpair", "/api/pair/:deviceID", {
      params: { deviceID: Schema.String },
      success: HttpApiSchema.NoContent,
      error: ForbiddenError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.unpair",
        summary: "Remove a paired device",
        description: `Remove one paired device, or every device paired before the list with the ID \`${PAIRED_OLDER_ID}\`. Its access, its open connections and its notifications end. Paired devices may not remove any.`,
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("server.connect", PAIRING_CONNECT_PATH, {
      params: { code: Schema.String },
      success: PairingSession,
      error: [UnauthorizedError, ForbiddenError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "server.connect",
        summary: "Redeem pairing code",
        description:
          "Redeem a pairing code. Browsers receive a session cookie and a redirect to the web app; requests that accept JSON receive a session token to use as the password.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "server" }))
