import { Fields, Profile } from "@openrho/schema/rho-profile"
import { Session } from "@openrho/schema/session"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ConflictError, ForbiddenError, ServiceUnavailableError } from "../errors.js"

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
const ProfileState = Schema.Struct({
  account: ProfileScope,
  profile: Schema.NullOr(Profile),
  device: Schema.NullOr(Profile),
})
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
  // What GET /v1/servers adds by id; each is absent when the cloud did not tell it.
  name: Schema.optional(Schema.String),
  sizeGb: Schema.optional(Schema.Number),
  place: Schema.optional(Schema.String),
  address: Schema.optional(Schema.String),
  monthlyUsd: Schema.optional(Schema.Number),
  nextBillAt: Schema.optional(Schema.String),
  endsAt: Schema.optional(Schema.String),
})
// One step of a server order, in the cloud's own words.
const ServerStep = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  state: Schema.Literals(["done", "current", "todo"]),
})
// The cloud's own status is a string: a state it adds later is kept as it is, never renamed here.
const ServerOrder = Schema.Struct({
  status: Schema.String,
  plan: Schema.optional(Schema.String),
  step: Schema.optional(Schema.String),
  steps: Schema.Array(ServerStep),
  note: Schema.optional(Schema.String),
  serverId: Schema.optional(Schema.String),
  updatedAt: Schema.optional(Schema.String),
})
// One of the account's other computers, as the desktop door lists it (core/rho/computers.ts). No token, ever.
const Computer = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  os: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  lastSeenAt: Schema.optional(Schema.String),
  online: Schema.Boolean,
  away: Schema.optional(Schema.Literals(["closed", "switched_off", "lost"])),
})

// A page the person shared from a chat (core/rho/pages.ts). `path` and `changed` are about the file on this computer.
const SharedPage = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  title: Schema.String,
  sizeBytes: Schema.Number,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  takenDown: Schema.optional(Schema.Boolean),
  path: Schema.optional(Schema.String),
  changed: Schema.optional(Schema.Boolean),
})
// Why a page was not shared: what the cloud answered, no internet, or the file itself.
const PageReason = Schema.Literals([
  "413",
  "409",
  "422",
  "pictures",
  "takenDown",
  "blocked",
  "room",
  "slow",
  "503",
  "offline",
  "failed",
  "unread",
  "notHtml",
  "imports",
])
const ShareAnswer = Schema.Struct({
  page: Schema.NullOr(SharedPage),
  reason: Schema.optional(PageReason),
  /** Files the page names that did not come along: whoever opens the link does not see them. */
  missing: Schema.optional(Schema.Array(Schema.String)),
})

// This computer as one of the account's computers, for the phone app (core/rho/remote.ts). No token, ever.
// What the app sells (core/rho/buy.ts). Credit takes a whole-dollar amount, or none for the pack Stripe prices itself.
const BuyItem = Schema.Literals([
  "credit",
  "tokens_lite",
  "tokens_pro",
  "tokens_max",
  "computer_month",
  "herald",
  "herald_plus",
  "herald_pro",
  "forge_plus",
  "forge_pro",
])
const Order = Schema.Struct({
  item: BuyItem,
  amount: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 1000 }))),
  withCart: Schema.optional(Schema.Boolean),
})

// Free chat by the month (core/rho/free-chat.ts). `limit` and `used` are tokens.
const FreeChat = Schema.Struct({
  card: Schema.Literals(["none", "ok"]),
  limit: Schema.Number,
  used: Schema.Number,
  resetsAt: Schema.String,
  models: Schema.Array(Schema.String),
  // Who pays the next message on one of these models, and on any other; null is nobody.
  pays: Schema.NullOr(Schema.Literals(["free", "plan", "credit"])),
  paysOther: Schema.NullOr(Schema.Literals(["free", "plan", "credit"])),
})

// DeskRho's card in Add-ons (core/rho/deskrho.ts).
const Deskrho = Schema.Struct({
  state: Schema.Literals(["buy", "getting_ready", "pick_number", "on", "off"]),
  number: Schema.NullOr(Schema.String),
  agents: Schema.Boolean,
})

// How the model's thinking shows in a chat (core/rho/account-settings.ts).
const Thinking = Schema.Literals(["open", "folded", "hidden"])

// A thumb on one of our models, or what the person wrote about an answer (core/rho/account.ts).
const AnswerFeedback = Schema.Struct({
  model: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  // Null takes the thumb back.
  thumb: Schema.optional(Schema.NullOr(Schema.Literals(["up", "down"]))),
  text: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2_000))),
})

const Remote = Schema.Struct({
  enabled: Schema.Boolean,
  // The account removed this computer (from the phone), which turned remote control off.
  removed: Schema.Boolean,
  // Until the person answered: the question to put to them, or that it is already on and they should be told.
  ask: Schema.optional(Schema.Literals(["first", "tell"])),
  // The chats let in one by one (`/remote-control`) while the computer as a whole stays shut. Absent when there is none.
  chats: Schema.optional(Schema.Array(Schema.String)),
  machine: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  // Whether the relay has this computer dialled in right now; null when the cloud could not say.
  online: Schema.NullOr(Schema.Boolean),
})

// One chat as the phone reaches it (`/remote-control`).
const RemoteChat = Schema.Struct({
  // Whether the phone reaches this chat: let in by itself, or with the whole computer.
  open: Schema.Boolean,
  whole: Schema.Boolean,
  // How many other chats were let in one by one.
  others: Schema.Int,
  // As in `Remote`.
  online: Schema.NullOr(Schema.Boolean),
  // Opens the chat on a phone that is signed in to the same account. Not a secret. Absent until the account knows this
  // computer, a moment after the first yes.
  link: Schema.optional(Schema.String),
})

// A voice of one's own (core/rho/voice-clones.ts). Its consent sentence and the line to read come from the service,
// with `{owner_name}` standing where the person's name goes; the app never types them itself.
const VoiceClone = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  ownerName: Schema.String,
  consentBasis: Schema.Literals(["own", "permission"]),
  createdAt: Schema.optional(Schema.String),
})
const VoiceClones = Schema.Struct({
  clones: Schema.Array(VoiceClone),
  max: Schema.Int,
  canMake: Schema.Boolean,
  canHear: Schema.Boolean,
  consent: Schema.Struct({ own: Schema.optional(Schema.String), permission: Schema.optional(Schema.String) }),
  consentLine: Schema.optional(Schema.String),
})
const NewVoice = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  owner_name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  // The clip as base64: 24 kHz mono 16-bit WAV, half a minute at most.
  ref_audio: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_000_000)),
  ref_text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1_000)),
  consent: Schema.Struct({ basis: Schema.Literals(["own", "permission"]), accepted: Schema.Literal(true) }),
})
// A plain id only: core puts it in the cloud's URL under the account session.
const CloneID = Schema.String.check(Schema.isMaxLength(256), Schema.isPattern(/^(?!.*\.\.)[\w.:-]+$/u))

// Keep It Running (core/keep-running): a chat moves to an always-on server and back.
const KeepMachine = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})
const KeepServer = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** `old`: its OpenRho does not know these moves yet. */
  state: Schema.Literals(["ready", "offline", "old"]),
  nextBillAt: Schema.optional(Schema.String),
  endsAt: Schema.optional(Schema.String),
})
const KeepMoved = Schema.Struct({
  sessionID: Session.ID,
  /** `held` and `handed`: on its way. `returning`: on its way back. */
  step: Schema.Literals(["home", "held", "handed", "there", "returning"]),
  machine: Schema.Struct({ id: Schema.String, name: Schema.String }),
  want: Schema.optional(Schema.Literals(["go", "back"])),
  busy: Schema.optional(Schema.Array(Schema.String)),
  error: Schema.optional(Schema.String),
  /** It does not try again by itself. */
  stopped: Schema.optional(Schema.Boolean),
  bytes: Schema.optional(Schema.Struct({ done: Schema.Number, all: Schema.Number })),
  /** When what is new there was last fetched, in milliseconds. */
  copied: Schema.optional(Schema.Number),
  brought: Schema.optional(
    Schema.Struct({
      beside: Schema.Array(Schema.Struct({ path: Schema.String, as: Schema.String })),
      refused: Schema.Array(Schema.String),
      unfit: Schema.Array(Schema.String),
      branch: Schema.optional(Schema.String),
      branches: Schema.Array(Schema.String),
      removed: Schema.Array(Schema.String),
      replaced: Schema.Number,
      kept: Schema.optional(Schema.String),
      stayed: Schema.Array(Schema.String),
      paused: Schema.Array(Schema.String),
      lost: Schema.optional(Schema.String),
    }),
  ),
})
const KeepLooked = Schema.Struct({
  folder: Schema.String,
  files: Schema.Number,
  bytes: Schema.Number,
  keys: Schema.Array(Schema.String),
  left: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      why: Schema.Literals(["made-again", "link-outside", "inner-repository", "special"]),
    }),
  ),
  helpers: Schema.Number,
  timers: Schema.Array(Schema.Struct({ name: Schema.String, command: Schema.Boolean })),
  busy: Schema.Array(Schema.String),
  refused: Schema.optional(Schema.String),
})
// Our tools as the Tools page uses them (core/rho/tools.ts): a fixed list, one press for one call.
const ToolName = Schema.Literals([
  "image.generate",
  "image.edit",
  "web.search",
  "sight.describe",
  "sight.read",
  "speech.transcribe",
  "voices.list",
  "voices.sample",
  "shaperho.make",
])
const ToolPress = Schema.Struct({
  // The press this call belongs to. The same id again is neither done nor charged twice.
  operation: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{8,100}$/u)),
  input: Schema.Record(Schema.String, Schema.Unknown),
  // Whose press it is, as the window shows it: refused while anybody else is signed in here.
  email: Schema.optional(Schema.String),
})
const ToolAnswer = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), result: Schema.Record(Schema.String, Schema.Unknown) }),
  Schema.Struct({ ok: Schema.Literal(false), code: Schema.String, message: Schema.String }),
])
// Which purse pays for a tool and what is left in it (core/guard/purse.ts), as the card before a big job says it.
const Purse = Schema.Struct({
  kind: Schema.Literals(["plan", "credit", "key", "local"]),
  provider: Schema.optional(Schema.String),
  left: Schema.optional(Schema.Finite),
  unit: Schema.optional(Schema.Literals(["dollars", "calls", "credits"])),
  calls: Schema.optional(Schema.Finite),
  planFirst: Schema.optional(Schema.Boolean),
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
      // modelsFailed: the last read of the account's models failed, as against still being on its way.
      success: Schema.NullOr(Schema.Struct({ email: Schema.String, modelsFailed: Schema.optional(Schema.Boolean) })),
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
      success: Schema.NullOr(
        Schema.Struct({
          balanceUsd: Schema.Number,
          // What is left today of the free hour of voice an AI plan brings; absent without one.
          voice: Schema.optional(Schema.Struct({ seconds: Schema.Number, resetsAt: Schema.String })),
        }),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.credit", "Get API credit", "The RHOBEAR account's prepaid API credit."),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.freeChat.get", "/api/experimental/rhobear/free-chat", {
      success: Schema.NullOr(FreeChat),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.freeChat.get",
        "Get free chat",
        "What is left of this month's free chat; null while signed out or while free chat is off.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.freeChat.card", "/api/experimental/rhobear/free-chat/card", {
      // No address: the card was checked already, or `said` is why no card helps on this computer.
      success: Schema.NullOr(
        Schema.Struct({ url: Schema.optional(Schema.String), said: Schema.optional(Schema.String) }),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.freeChat.card",
        "Check a card",
        "A Stripe address where a card is checked for free chat. Nothing is charged.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.checkout", "/api/experimental/rhobear/checkout", {
      payload: Order,
      success: Schema.NullOr(
        Schema.Struct({
          url: Schema.optional(Schema.String),
          cart: Schema.optional(Schema.Array(Schema.String)),
          // The cloud does not sell the open pack: the window asks for a whole-dollar amount in its own field.
          field: Schema.optional(Schema.Boolean),
        }),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.checkout",
        "Start a checkout",
        "A Stripe checkout address for the signed-in account, what else the cart would charge, or that credit needs an amount typed in the app.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.owned", "/api/experimental/rhobear/owned", {
      query: { item: BuyItem },
      success: Schema.NullOr(Schema.Struct({ value: Schema.Number })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.owned",
        "Get what is owned",
        "The credit balance, or 1 once a bought plan is active.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.deskrho.get", "/api/experimental/rhobear/deskrho", {
      success: Schema.NullOr(Deskrho),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.deskrho.get", "Get DeskRho", "Where the signed-in account is with DeskRho."),
    ),
  )
  .add(
    HttpApiEndpoint.put("rhobear.deskrho.update", "/api/experimental/rhobear/deskrho", {
      payload: Schema.Struct({ agents: Schema.Boolean }),
      success: Schema.NullOr(Deskrho),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.deskrho.update",
        "Switch DeskRho",
        "Whether the account's agents may run its front desk.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.deskrho.open", "/api/experimental/rhobear/deskrho/open", {
      success: Schema.NullOr(Schema.Struct({ url: Schema.String })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.deskrho.open", "Open DeskRho", "A one-time sign-in address for the DeskRho page."),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.thinking.get", "/api/experimental/rhobear/thinking", {
      success: Schema.NullOr(Schema.Struct({ thinking: Schema.optional(Thinking) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.thinking.get",
        "Get how thinking shows",
        "The account's choice for all of its devices.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("rhobear.thinking.update", "/api/experimental/rhobear/thinking", {
      payload: Schema.Struct({ thinking: Thinking }),
      success: Schema.NullOr(Schema.Struct({ thinking: Schema.optional(Thinking) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.thinking.update", "Set how thinking shows", "For all of the account's devices."),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.feedback", "/api/experimental/rhobear/feedback", {
      payload: AnswerFeedback,
      success: Schema.NullOr(Schema.Struct({ sent: Schema.Literal(true) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.feedback",
        "Send a thumb or a note",
        "What the person thinks of one of our models, with their account.",
      ),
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
    HttpApiEndpoint.get("rhobear.computers", "/api/experimental/rhobear/computers", {
      success: Schema.NullOr(Schema.Struct({ computers: Schema.Array(Computer) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.computers",
        "List the account's computers",
        "The account's other computers, with whether each is online. The computer this answers on is left out.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.serverOrder", "/api/experimental/rhobear/servers/order", {
      success: Schema.NullOr(ServerOrder),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.serverOrder",
        "Get the server order",
        "The account's latest server order and how far it got.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.pages.list", "/api/experimental/rhobear/pages", {
      success: Schema.NullOr(Schema.Struct({ pages: Schema.Array(SharedPage) })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.pages.list",
        "List shared pages",
        "The pages the RHOBEAR account shared, each with the file on this computer when it came from here.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.pages.share", "/api/experimental/rhobear/pages", {
      // The file is read by this computer's core, never by the app, and only a real .html/.htm file of at most 5 MB.
      payload: Schema.Struct({
        path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096)),
        // The chat's folder: the page must really stand in it, links resolved.
        folder: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096)),
      }),
      success: Schema.NullOr(ShareAnswer),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.pages.share",
        "Share a page",
        "Share one .html or .htm page from this computer, or put its new version behind the link it already has.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("rhobear.pages.takeBack", "/api/experimental/rhobear/pages/:pageID", {
      params: { pageID: Schema.String.check(Schema.isMaxLength(256), Schema.isPattern(/^(?!.*\.\.)[\w.:-]+$/u)) },
      success: Schema.NullOr(Schema.Struct({ taken: Schema.Boolean })),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.pages.takeBack",
        "Take a page back",
        "Stop a shared page's link from opening anything.",
      ),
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
    HttpApiEndpoint.get("rhobear.remote.chat.get", "/api/experimental/rhobear/remote/chat/:sessionID", {
      params: { sessionID: Session.ID },
      success: Schema.NullOr(RemoteChat),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.chat.get",
        "Get remote control of one chat",
        "Whether the phone reaches this chat, whether this computer is online, and the link that opens the chat there.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("rhobear.remote.chat.update", "/api/experimental/rhobear/remote/chat/:sessionID", {
      params: { sessionID: Session.ID },
      payload: Schema.Struct({ open: Schema.Boolean }),
      success: Schema.NullOr(RemoteChat),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.chat.update",
        "Put one chat on the phone, or end that",
        "Lets the account's phone reach this chat and no other while the computer as a whole stays shut. Ending the last one closes the relay socket. Changes nothing while the whole computer is reachable.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.remote.old.get", "/api/experimental/rhobear/remote/old", {
      success: Schema.Struct({ gone: Schema.Boolean }),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.old.get",
        "Ask about the old way in",
        "Whether this computer had the phone's old way in (a tunnel, before 2.6.0) and the person was not told yet that it is gone.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("rhobear.remote.old.told", "/api/experimental/rhobear/remote/old", {
      success: Schema.Struct({ gone: Schema.Boolean }),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.remote.old.told",
        "Note that the person was told",
        "The person read once that the old way in is gone; it is not said again.",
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
    HttpApiEndpoint.get("rhobear.tools.list", "/api/experimental/rhobear/tools", {
      success: Schema.NullOr(
        Schema.Array(Schema.Struct({ tool: ToolName, ready: Schema.Boolean, price: Schema.optional(Schema.Finite) })),
      ),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.tools.list",
        "List RHOBEAR tools",
        "Our tools for the account signed in here: whether each works now and what one use costs; null when signed out.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.tools.use", "/api/experimental/rhobear/tools/:tool", {
      params: { tool: ToolName },
      payload: ToolPress,
      success: ToolAnswer,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.tools.use",
        "Use a RHOBEAR tool",
        "One press on the Tools page: one call of one of our tools, paid as in a chat. A refusal comes back with its code.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.tools.purse", "/api/experimental/rhobear/tools/purse", {
      query: { price: Schema.optional(Schema.NumberFromString.check(Schema.isFinite())) },
      success: Schema.NullOr(Purse),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.tools.purse",
        "What pays for a tool",
        "Which purse pays for one use of a tool at this price in dollars, and what is left in it; null when it could not be read.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.voice.clones.list", "/api/experimental/rhobear/voice/clones", {
      success: Schema.NullOr(VoiceClones),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.voice.clones.list",
        "List your voices",
        "The voices the account has made, how many it may make, and the consent words the service sends.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.picture", "/api/experimental/rhobear/picture", {
      payload: Schema.Struct({
        prompt: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2_000)),
        // The same number again is the same order: it is never paid twice.
        operation: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{8,80}$/u)),
      }),
      success: Schema.Struct({ pictures: Schema.Array(Schema.String) }),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.picture",
        "Draw pictures with Imagine",
        "Draw pictures from words. One order has one price, paid from the account's credit.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.voice.clones.create", "/api/experimental/rhobear/voice/clones", {
      payload: NewVoice,
      success: Schema.Struct({ id: Schema.String, name: Schema.String }),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.voice.clones.create",
        "Make a voice",
        "Make a copy of a voice from a recording that starts with the consent line. It can take up to two minutes.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.voice.clones.sample", "/api/experimental/rhobear/voice/clones/:cloneID/sample", {
      params: { cloneID: CloneID },
      success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.voice.clones.sample", "Hear a voice", "A free sample of one saved voice, as WAV."),
    ),
  )
  .add(
    HttpApiEndpoint.delete("rhobear.voice.clones.remove", "/api/experimental/rhobear/voice/clones/:cloneID", {
      params: { cloneID: CloneID },
      success: Schema.Struct({ deleted: Schema.Boolean }),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.voice.clones.remove",
        "Delete a voice",
        "Delete one saved voice. The consent record stays, as the privacy page says.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.profile.get", "/api/experimental/rhobear/profile", {
      success: Schema.NullOr(ProfileState),
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route("experimental.rhobear.profile.get", "Get About you", "Read the current account or device profile."),
    ),
    HttpApiEndpoint.put("rhobear.profile.update", "/api/experimental/rhobear/profile", {
      payload: Schema.Struct({
        account: ProfileScope,
        revision: Schema.NullOr(Revision),
        fields: Schema.NullOr(Fields),
      }),
      success: ProfileState,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.profile.update",
        "Save or delete About you",
        "Apply changes to the current profile revision, or delete it.",
      ),
    ),
    HttpApiEndpoint.put("rhobear.profile.discardDevice", "/api/experimental/rhobear/profile/device", {
      payload: Schema.Struct({ revision: Revision }),
      success: Schema.Null,
      error: [ForbiddenError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.profile.discardDevice",
        "Discard device answers",
        "Remove the signed-out About you answers from this service.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.keepRunning.list", "/api/experimental/rhobear/keep-running", {
      success: Schema.Array(KeepMoved),
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.list",
        "List chats that moved",
        "The chats that went to an always-on server or came back, and how far each move is.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.keepRunning.servers", "/api/experimental/rhobear/keep-running/servers", {
      success: Schema.NullOr(Schema.Array(KeepServer)),
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.servers",
        "List always-on servers",
        "The account's servers a chat can move to; null when signed out.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("rhobear.keepRunning.look", "/api/experimental/rhobear/keep-running/:sessionID", {
      params: { sessionID: Session.ID },
      success: KeepLooked,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.look",
        "Look before a move",
        "What comes along when this chat moves to a server, and what cannot.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keepRunning.go", "/api/experimental/rhobear/keep-running/:sessionID/go", {
      params: { sessionID: Session.ID },
      payload: Schema.Struct({ machine: KeepMachine }),
      success: KeepMoved,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.go",
        "Keep a chat running",
        "Moves the chat with its folder, helpers and timers to an always-on server. Nothing runs there before all of it arrived.",
      ),
    ),
  )
  .add(
    // A call of its own, so that the guard can say it when a program asks for it.
    HttpApiEndpoint.post(
      "rhobear.keepRunning.goWithKeys",
      "/api/experimental/rhobear/keep-running/:sessionID/go-with-keys",
      {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ machine: KeepMachine, keys: Schema.Array(Schema.String) }),
        success: KeepMoved,
        error: [ForbiddenError, ConflictError, ServiceUnavailableError],
      },
    ).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.goWithKeys",
        "Keep a chat running, with files that hold keys",
        "The same move, and the named files with keys go along.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keepRunning.back", "/api/experimental/rhobear/keep-running/:sessionID/back", {
      params: { sessionID: Session.ID },
      success: KeepMoved,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.back",
        "Bring a chat back",
        "Brings the chat back with everything that happened on the server.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keepRunning.copy", "/api/experimental/rhobear/keep-running/:sessionID/copy", {
      params: { sessionID: Session.ID },
      success: KeepMoved,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.copy",
        "Fetch what is new",
        "Fetches what the chat did on the server since the last time, while it goes on there.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keepRunning.giveUp", "/api/experimental/rhobear/keep-running/:sessionID/give-up", {
      params: { sessionID: Session.ID },
      success: KeepMoved,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.giveUp",
        "Give a move up",
        "Leaves the chat on this computer, once it is sure that the server does not run it.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("rhobear.keepRunning.runHere", "/api/experimental/rhobear/keep-running/:sessionID/run-here", {
      params: { sessionID: Session.ID },
      success: KeepMoved,
      error: [ForbiddenError, ConflictError, ServiceUnavailableError],
    }).annotateMerge(
      route(
        "experimental.rhobear.keepRunning.runHere",
        "Run a chat here again",
        "For a server that is gone: the chat goes on here with what was fetched last.",
      ),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "rhobear", description: "Experimental RHOBEAR account routes." }))
