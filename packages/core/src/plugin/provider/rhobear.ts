import { hostname } from "node:os"
import { define } from "@openrho/plugin/effect/plugin"
import type { SessionRequestKind } from "@openrho/plugin/effect/session"
import { Effect, Option, Queue, Schedule, Schema, Scope, Stream } from "effect"
import { HttpClient } from "effect/http"
import { Bus } from "../../bus"
import { Money } from "@openrho/schema/money"
import type { Agent } from "../../agent"
import { Config } from "../../config"
import { ConfigEntryObserver } from "../../config/plugin/entry-observer"
import { Integration } from "../../integration"
import { Model } from "../../model"
import { Provider } from "../../provider"
import type { Session } from "../../session"
import { Variant } from "../../variant"
import type { CredentialVault } from "../../rho/credential-vault"
import { systemVault } from "../../rho/credential-vault"
import type { Fetch } from "../../rho/device"
import { onAccountAsked } from "../../rho/account-asked"
import { modelsArrived, modelsRefused } from "../../rho/models-read"
import { inferenceCatalog, inferenceCredit, planCredits, type CatalogEntry, type PlanCredits } from "../../rho/account"
import { RhoChat } from "../../rho/chat"
import { FreeChat } from "../../rho/free-chat"
import { inferenceKeyCache, inferenceKeyReachesClaude } from "../../rho/inference"
import { exactName, uniqueNames } from "../../rho/model-name"
import { listInferenceModels, ModelsRefused, type InferenceModel } from "../../rho/models"
import {
  CLAUDE_LINK_INTEGRATION,
  makeClaudeLinkOAuth,
  makeRhoBrowserOAuth,
  makeRhoOAuth,
  VAULT_MARKER,
} from "../../rho/oauth"
import { claudeLinkStatus } from "../../rho/claude-link"
import { authorizeInferenceRequest } from "../../rho/request"
import { readCloudCredential, readCloudSession, rhoHome } from "../../rho/session"
import { WebSearch } from "../../websearch"
import { WebSearchMcp } from "../websearch/mcp"
import { activeCredential } from "./credential-settings"
import { ProviderRefresh } from "./refresh"

const integrationID = "rhobear"
const providerID = Provider.ID.make(integrationID)
const sdkPackage = "@openrho/ai/providers/openai-compatible"
// What the plan models speak. It asks the maker to store nothing and to send the thinking back sealed.
const responsesPackage = "@openrho/ai/providers/openai/responses"
// Claude with a plan speaks its maker's Messages API: its thinking comes back whole and its prompt is cached.
const messagesPackage = "@openrho/ai/providers/anthropic"
const buyPage = "https://api.rhobear.ai/buy/api"
// A linked Claude organization's models: same OpenRho key and proxy, billed to the customer's Claude organization.
const claudeProviderID = Provider.ID.make(CLAUDE_LINK_INTEGRATION)

type Dependencies = {
  home: string
  vault: CredentialVault
  label: string
  send?: Fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** Test seam: the first wait before a failed model list is read again; default one second. */
  retryMs?: number
}
type Catalog = {
  sessionId?: string
  baseUrl?: string
  models: (InferenceModel & { price?: CatalogEntry["price"] })[]
  creditUsd?: number
  plan?: PlanCredits | null
  connection?: Effect.Success<ReturnType<Parameters<typeof activeCredential>[0]["integration"]["connection"]["active"]>>
}
type ClaudeCatalog = {
  sessionId?: string
  baseUrl?: string
  models: { id: string; name: string }[]
  connection?: Catalog["connection"]
}

/** The sign-in itself is missing or changed, so asking again answers the same; anything else may be a slow moment. */
class SignedOut extends Error {}

export function makeRhoPlugin(deps: Dependencies) {
  // Without this one slow credential store or dropped request leaves a signed-in person with no models for ten minutes.
  // Waits 1, 2, 4, 8 ... and at most 30 seconds, until the list is there or the sign-in is gone.
  const again = {
    schedule: Schedule.min([Schedule.exponential(deps.retryMs ?? 1000), Schedule.spaced("30 seconds")]),
    while: (error: unknown) => !(error instanceof SignedOut || error instanceof ModelsRefused),
  }
  const inference = inferenceKeyCache(deps.vault, deps.home)
  // Shared by every open folder: a new one starts from the last good list instead of an empty one, and the folders
  // read the account once between them.
  const shared: { good?: Catalog; reading?: { sessionId: unknown; catalog: Promise<Catalog> } } = {}
  const readCatalog = (sessionId: unknown) => {
    if (shared.reading && shared.reading.sessionId === sessionId) return shared.reading.catalog
    const catalog = catalogOf(sessionId).then((good) => (shared.good = good))
    const reading = { sessionId, catalog }
    shared.reading = reading
    const done = () => {
      if (shared.reading === reading) shared.reading = undefined
    }
    catalog.then(done, done)
    return catalog
  }
  const catalogOf = async (sessionId: unknown): Promise<Catalog> => {
    const session = await readCloudCredential(deps.vault, deps.home)
    if (!session || sessionId !== session.sessionId) throw new SignedOut("Account session is unavailable")
    const key = await inference.read(session, true)
    if (!key) throw new Error("Account inference key is unavailable")
    const listed = await listInferenceModels(key.baseUrl, key.token, deps.send)
    if (!listed.length) throw new Error("The model list came back empty")
    // The balance and the catalog's names and prices are labels only: a failed read never hides the models, and
    // leaves what the last good read said.
    const before = shared.good?.sessionId === session.sessionId ? shared.good : undefined
    const [creditUsd, plan, catalog, free] = await Promise.all([
      inferenceCredit(session.url, session.token, deps.send).catch(() => before?.creditUsd),
      planCredits(session.url, session.token, deps.send).catch(() => before?.plan),
      inferenceCatalog(session.url, session.token, deps.send).catch(() => undefined),
      FreeChat.read(key, deps.send).catch(() => undefined),
    ])
    if (free !== undefined) FreeChat.remember(session.sessionId, free)
    const known = new Map(before?.models.map((model) => [model.id, model]))
    const models = catalog
      ? catalogNames(listed, catalog).map((model) => withFacts(model, catalog.get(model.id)))
      : catalogNames(listed, known, false).map((model) => withFacts(model, known.get(model.id)))
    return { sessionId: session.sessionId, baseUrl: key.baseUrl, models, creditUsd, plan }
  }
  const lastGood = (): Catalog => {
    const session = shared.good && readCloudSession(deps.home)
    return shared.good && session?.sessionId === shared.good.sessionId ? shared.good : { models: [] }
  }
  return define<Bus.Service | Scope.Scope | HttpClient.HttpClient>({
    id: "rho.provider.rhobear",
    effect: Effect.fn(function* (ctx) {
      const http = yield* HttpClient.HttpClient
      // Web search is RHOBEAR's own MCP tool for everybody signed in; any other service only somebody who names it.
      yield* ctx.websearch.transform((editor) => {
        editor.add({
          id: WebSearch.ID.make("rhobear"),
          name: "RHOBEAR Search",
          first: () => readCloudSession(deps.home) !== undefined,
          execute: (input) => search(deps, http, input.query),
        })
      })
      yield* ctx.integration.transform((editor) => {
        editor.update(integrationID, (integration) => {
          integration.name = "RHOBEAR"
        })
        // Apple, Google and GitHub plus email on every RHOBEAR sign-in; phone approval stays for OpenRho users.
        for (const kind of ["apple", "google", "github", "email"] as const)
          editor.method.update(makeRhoBrowserOAuth(deps, kind))
        editor.method.update(makeRhoOAuth(deps))
        editor.update(CLAUDE_LINK_INTEGRATION, (integration) => {
          integration.name = "Claude account"
        })
        editor.method.update(makeClaudeLinkOAuth(deps))
      })
      const discovered = yield* ProviderRefresh.start<Catalog>({
        integrationID,
        initial: lastGood(),
        active: ctx.integration.connection.active(integrationID),
        reload: Effect.andThen(ctx.provider.reload(), ctx.agent.reload()),
        load: () =>
          Effect.gen(function* () {
            const { connection, credential } = yield* activeCredential(ctx, integrationID)
            // Connected, but the saved sign-in could not be opened just now: not the same as signed out.
            if (connection && !credential) return yield* Effect.fail(new Error("The saved sign-in could not be read"))
            if (credential?.type !== "oauth" || credential.access !== VAULT_MARKER) {
              inference.clear()
              return { connection, value: { models: [] }, poll: false }
            }
            // Recorded for the sign-in this read was for: by the time it fails another account may have signed in.
            const sessionId = credential.metadata?.sessionId
            const catalog = yield* Effect.tryPromise({
              try: () => readCatalog(sessionId),
              catch: (cause) => cause,
            }).pipe(Effect.tapError((error) => Effect.sync(() => modelsRefused(sessionId, error))))
            modelsArrived(sessionId)
            return { connection, value: { ...catalog, connection }, poll: true }
          }).pipe(
            // An empty list looks like "no models" on every screen, so each failed read leaves its reason in the log.
            Effect.tapError((error) =>
              Effect.logWarning("RHOBEAR models could not be read", {
                reason: error instanceof Error ? error.message : "unknown",
              }),
            ),
            Effect.retry(again),
            Effect.catch(() =>
              Effect.gen(function* () {
                inference.clear()
                shared.good = undefined
                return {
                  connection: yield* ctx.integration.connection.active(integrationID),
                  value: { models: [] },
                  poll: true,
                }
              }),
            ),
          ),
      })
      // One reload at a time is enough: a read in progress is joined, not started twice.
      const asked = yield* Queue.sliding<void>(1)
      yield* Effect.addFinalizer(
        (
          (stop) => () =>
            Effect.sync(stop)
        )(onAccountAsked(() => Queue.offerUnsafe(asked, undefined))),
      )
      yield* Queue.take(asked).pipe(Effect.andThen(discovered.refresh), Effect.forever, Effect.forkScoped)
      // The linked Claude organization's models, read from the cloud on the RHOBEAR session; never a Claude token here.
      const linked = yield* ProviderRefresh.start<ClaudeCatalog>({
        integrationID: CLAUDE_LINK_INTEGRATION,
        initial: { models: [] },
        active: ctx.integration.connection.active(CLAUDE_LINK_INTEGRATION),
        reload: ctx.provider.reload(),
        load: Effect.fn(function* () {
          const { connection, credential } = yield* activeCredential(ctx, CLAUDE_LINK_INTEGRATION)
          if (credential?.type !== "oauth" || credential.access !== VAULT_MARKER)
            return { connection, value: { models: [] }, poll: false }
          const value = yield* Effect.tryPromise({
            try: async () => {
              const session = await readCloudCredential(deps.vault, deps.home)
              if (!session || credential.metadata?.sessionId !== session.sessionId)
                throw new SignedOut("Account session is unavailable")
              const key = await inference.read(session, true)
              if (!key) throw new Error("Account inference key is unavailable")
              // A key made before keys were marked as OpenRho's is refused for Claude: offer no Claude model on it.
              if (!inferenceKeyReachesClaude(session, deps.home)) return { models: [] }
              const status = await claudeLinkStatus(session.url, session.token, deps.send)
              return status.status === "connected"
                ? { sessionId: session.sessionId, baseUrl: key.baseUrl, models: status.models, connection }
                : { models: [] }
            },
            catch: (cause) => cause,
          }).pipe(
            Effect.retry(again),
            Effect.orElseSucceed(() => ({ models: [] })),
          )
          return { connection, value, poll: true }
        }),
      })
      yield* ctx.provider.transform((editor) => {
        const { baseUrl, models, connection } = linked.current
        if (!baseUrl || !models.length) return
        editor.add({
          info: {
            id: claudeProviderID,
            integrationID: Integration.ID.make(CLAUDE_LINK_INTEGRATION),
            name: "Claude",
            activation: "auto",
            package: sdkPackage,
            settings: { baseURL: baseUrl },
          },
          sourceConnection: connection,
          models: models.map((model) => ({
            ...Model.Info.default(claudeProviderID, Model.ID.make(model.id)),
            name: model.name,
            package: sdkPackage,
            capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
          })),
        })
      })
      yield* ctx.provider.transform((editor) => {
        const { baseUrl, models, connection } = discovered.current
        if (!baseUrl || !models.length) return
        const name = accountName(discovered.current)
        editor.add({
          info: {
            id: providerID,
            integrationID: Integration.ID.make(integrationID),
            name,
            activation: "auto",
            package: sdkPackage,
            settings: { baseURL: baseUrl },
          },
          sourceConnection: connection,
          models: models.map((model) => {
            const spoken = model.responses ? responsesPackage : model.messages ? messagesPackage : sdkPackage
            return {
              ...Model.Info.default(providerID, Model.ID.make(model.id)),
              name: model.name,
              package: spoken,
              capabilities: { tools: model.tools, input: model.vision ? ["text", "image"] : ["text"], output: ["text"] },
              // No output limit: the engine would send it as a cap on the answer. The Messages API has to be told one,
              // and without it the engine sends 32,000: there the model's whole output is the limit.
              limit: { context: model.context ?? 0, output: model.output ?? 0 },
              variants: model.efforts
                ? [
                    ...Variant.resolve(
                      { ...Model.Info.default(providerID, Model.ID.make(model.id)), package: spoken },
                      [{ type: "effort", values: model.efforts }],
                    ),
                  ]
                : [],
              ...(model.recommended
                ? {
                    settings: { reasoningEffort: model.recommended },
                    defaultVariant: Model.VariantID.make(model.recommended),
                  }
                : {}),
              // The catalog's retail price, which is what the account pays; it lists no cached-input discount.
              ...(model.price
                ? {
                    cost: [
                      {
                        input: Money.USDPerMillionTokens.make(model.price.input),
                        output: Money.USDPerMillionTokens.make(model.price.output),
                        cache: { read: Money.USDPerMillionTokens.zero, write: Money.USDPerMillionTokens.zero },
                      },
                    ],
                  }
                : {}),
            }
          }),
        })
      })
      const config = yield* Effect.serviceOption(Config.Service)
      const settings = Option.isSome(config)
        ? yield* ConfigEntryObserver.observe(config.value, ctx.event, ctx.agent.reload(), (entries) =>
            Config.latest(entries, "model"),
          )
        : { entries: [] }
      // Chat starts on a model of the free amount. What the person picked, or set in their settings, comes first: the
      // app and automations take a model set here before the one the settings name.
      yield* ctx.agent.transform((editor) => {
        if (Config.latest(settings.entries, "model") !== undefined) return
        const { sessionId, models } = discovered.current
        const first = FreeChat.starts(FreeChat.known(sessionId), models)
        if (!first || !editor.get(RhoChat.agentID)) return
        editor.update(RhoChat.agentID, (agent) => {
          agent.model ??= {
            providerID,
            id: Model.ID.make(first.id),
            ...(first.variant && { variant: Model.VariantID.make(first.variant) }),
          }
        })
      })
      /** Which month's end was said in a chat, for this sign-in. */
      const saidKey = (sessionId: string | undefined) => `free-chat-said/${sessionId ?? ""}`
      const freeNow = async () => {
        const session = readCloudSession(deps.home)
        const key = session && (await inference.read(session))
        if (!session || !key) return undefined
        const state = await FreeChat.read(key, deps.send)
        FreeChat.remember(session.sessionId, state)
        return { sessionId: session.sessionId, state }
      }
      const isFreeRefusal = async (response: Response) =>
        [400, 402, 409].includes(response.status) && FreeChat.refusedFree(await response.clone().text())
      /** A title or a summary has an agent of its own; it is paid like the chat it is for. */
      const chatAgent = (event: { sessionID: Session.ID; agent: Agent.ID; kind: SessionRequestKind }) =>
        event.kind === "primary"
          ? Effect.succeed(event.agent)
          : ctx.session.get({ sessionID: event.sessionID }).pipe(
              Effect.map((session) => session.agent ?? event.agent),
              Effect.orElseSucceed(() => event.agent),
            )
      const authorize = (sessionId: () => string | undefined) => (event: { request: Request }) =>
        Effect.tryPromise({
          try: async () => {
            if (event.request.headers.get("authorization") !== `Bearer ${VAULT_MARKER}`) return
            const session = readCloudSession(deps.home)
            if (!session || session.sessionId !== sessionId()) {
              inference.clear()
              throw new Error("Account session is unavailable")
            }
            const key = await inference.read(session)
            if (!key || readCloudSession(deps.home)?.sessionId !== session.sessionId)
              throw new Error("Account inference key is unavailable")
            event.request = authorizeInferenceRequest(event.request, key)
          },
          catch: (cause) => cause,
        }).pipe(Effect.orDie)
      yield* ctx.session.hook(
        "http.request",
        (event) =>
          Effect.gen(function* () {
            const asked = event.request
            yield* authorize(() => discovered.current.sessionId)(event)
            // Not on the account's key: a key of the person's own pays for itself.
            if (event.request === asked) return
            if ((yield* chatAgent(event)) !== RhoChat.agentID) return
            const { sessionId } = discovered.current
            const said = yield* ctx.storage.get(saidKey(sessionId))
            const asks = FreeChat.asks({
              model: event.model.id,
              state: FreeChat.known(sessionId),
              ...(typeof said === "string" && { said }),
            })
            event.request.headers.set(FreeChat.HEADER, asks)
          }),
        { providerID },
      )
      yield* ctx.session.hook(
        "http.request",
        authorize(() => linked.current.sessionId),
        { providerID: claudeProviderID },
      )
      // The cloud says a Claude refusal plainly (spend limit reached, link ended); pass its sentence on as the error.
      yield* ctx.session.hook(
        "http.response",
        (event) =>
          Effect.promise(async () => {
            if (event.response.ok || event.response.headers.get("content-type")?.includes("text/event-stream")) return
            const body: unknown = await event.response
              .clone()
              .json()
              .catch(() => undefined)
            const message = body && typeof body === "object" ? (body as { message?: unknown }).message : undefined
            if (typeof message !== "string" || !message) return
            await event.response.body?.cancel()
            event.response = Response.json({ error: { message } }, { status: event.response.status })
          }),
        { providerID: claudeProviderID },
      )
      // A chat too long for one more message is summed up first, and a refusal of that ends the turn before the message is
      // asked for. Heard here and not at the request, for a summary written ahead in the background shows it to nobody.
      yield* ctx.event.subscribe({ types: ["session.compaction.failed"] }).pipe(
        Stream.runForEach((event) => {
          const { sessionId } = discovered.current
          const month = FreeChat.known(sessionId)
          return month && FreeChat.saidWhoPays(event.data.error.response?.body)
            ? ctx.storage.set(saidKey(sessionId), month.resetsAt)
            : Effect.void
        }),
        Effect.forkScoped({ startImmediately: true }),
      )
      // OpenRho shows a 402 once without retrying; say where to top up instead of the proxy's raw error.
      yield* ctx.session.hook(
        "http.response",
        (event) =>
          Effect.gen(function* () {
            if (!event.request.headers.has(FreeChat.HEADER) || event.response.ok) return
            const refused = FreeChat.refusal(
              event.response.status,
              yield* Effect.promise(() =>
                event.response
                  .clone()
                  .json()
                  .catch(() => undefined),
              ),
            )
            if (!refused) return
            // Asked again right away: only the proxy knows who pays from here on.
            const now = refused === "used-up" ? yield* Effect.promise(() => freeNow().catch(() => undefined)) : undefined
            const payer = now?.state?.pays
            const says = payer === "credit" || payer === "plan" ? (`used-up-${payer}` as const) : refused
            // A title shows its refusal to nobody; a summary's is heard above, once the chat shows it.
            if (now?.state && says !== refused && event.kind === "primary")
              yield* ctx.storage.set(saidKey(now.sessionId), now.state.resetsAt)
            yield* Effect.promise(async () => event.response.body?.cancel())
            const { status } = event.response
            const wait = event.response.headers.get("retry-after")
            event.response = Response.json(
              { error: { message: FreeChat.SAID[says], code: `${FreeChat.CODE}${says}` } },
              // A 409 would be tried again and again, and the person reads the reason only after that.
              { status: status === 409 ? 402 : status, headers: wait ? { "retry-after": wait } : {} },
            )
          }),
        { providerID },
      )
      yield* ctx.session.hook(
        "http.response",
        (event) =>
          Effect.promise(async () => {
            if (event.response.status === 401 || event.response.status === 403) inference.clear()
            if (await isFreeRefusal(event.response)) return
            // A plan model is paid by the plan alone. The cloud's own answer says why it did not pay, with the way to
            // the plans, so it stands as it is: never that the balance ran out.
            if (discovered.current.models.some((model) => model.id === event.model.id && model.planOnly)) {
              if (event.response.status !== 403) return
              const body: unknown = await event.response
                .clone()
                .json()
                .catch(() => undefined)
              const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code
              // A refusal of the plan is about paying, not about who is signed in, and a 403 reads as a failed sign-in.
              if (typeof code === "string" && code.startsWith("plan_"))
                event.response = new Response(event.response.body, { status: 402, headers: event.response.headers })
              return
            }
            if (event.response.status !== 402) return
            await event.response.body?.cancel()
            event.response = Response.json(
              { error: { message: `Your RHOBEAR balance has run out. Add credit at ${buyPage}` } },
              { status: 402 },
            )
          }),
        { providerID },
      )
    }),
  })
}

/**
 * The provider's name carries what is left, in the order the cloud spends it: the plan's credits, then the prepaid
 * dollars. Someone with a plan and no prepaid credit is not out of credit.
 */
export function accountName(account: { creditUsd?: number; plan?: PlanCredits | null }) {
  const { creditUsd, plan } = account
  const paysFromWallet = !plan || (plan.left < 1 && plan.walletAfterPlan && !!creditUsd)
  if (!paysFromWallet) return `RHOBEAR · ${Math.floor(plan.left).toLocaleString("en-US")} plan credits left`
  return creditUsd === undefined ? "RHOBEAR" : `RHOBEAR · $${creditUsd.toFixed(2)} left`
}

const SearchOutput = Schema.Struct({
  structuredContent: Schema.Struct({
    results: Schema.Array(
      Schema.Struct({
        title: Schema.String,
        url: Schema.String,
        description: Schema.String,
      }),
    ),
  }),
})

/** RHOBEAR's hosted `web.search` over MCP. The session token only goes back to the cloud that issued it. */
const search = Effect.fn("RhoWebSearch.search")(function* (
  deps: Dependencies,
  http: HttpClient.HttpClient,
  query: string,
) {
  const session = yield* Effect.tryPromise({
    try: () => readCloudCredential(deps.vault, deps.home),
    catch: (cause) => cause,
  })
  if (!session) return yield* Effect.fail(new Error("Sign in to RHOBEAR to search the web"))

  const url = new URL("/mcp", session.url).toString()
  const headers = { authorization: `Bearer ${session.token}` }
  const client = HttpClient.withScope(HttpClient.filterStatusOk(http))
  const run = Effect.gen(function* () {
    const initialized = yield* client.execute(
      WebSearchMcp.postJson(
        url,
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "OpenRho", version: "1.0" },
          },
        },
        headers,
      ),
    )
    const sessionID = initialized.headers["mcp-session-id"]
    yield* WebSearchMcp.readBody(initialized, "RHOBEAR search initialize")
    if (!sessionID) return yield* Effect.fail(new Error("RHOBEAR search did not start a session"))

    // MCP requires this notification on the same session before any other request.
    yield* client.execute(
      WebSearchMcp.postJson(
        url,
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { ...headers, "mcp-session-id": sessionID },
      ),
    )

    const response = yield* client.execute(
      WebSearchMcp.postJson(
        url,
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "web.search", arguments: { query, max_results: 8 } },
        },
        { ...headers, "mcp-session-id": sessionID },
      ),
    )
    const body = yield* WebSearchMcp.readBody(response, "RHOBEAR web search")
    // A refusal ("your credit cannot pay") comes back as a result marked as an error, with the reason in words.
    const status = yield* WebSearchMcp.parseResponse(body.toString("utf8"), WebSearchMcp.ToolStatus)
    if (status?.isError) return yield* WebSearchMcp.toolError(status, "web.search")
    const result = yield* WebSearchMcp.parseResponse(body.toString("utf8"), SearchOutput)
    if (!result) return []
    return result.structuredContent.results.map((item) => ({
      url: item.url,
      title: item.title,
      content: item.description,
      time: {},
    }))
  })

  return yield* run.pipe(WebSearchMcp.withTimeout("RHOBEAR web search"))
})

export const RhoPlugin = makeRhoPlugin({ home: rhoHome(), vault: systemVault({ home: rhoHome() }), label: hostname() })

const withFacts = <T extends { context?: number }>(
  model: T,
  said: { context?: number; price?: CatalogEntry["price"] } | undefined,
) => {
  // What the endpoint itself says about its model comes first.
  const context = model.context ?? said?.context
  return { ...model, ...(context ? { context } : {}), price: said?.price }
}

/**
 * The proxy labels few models; the catalog names the rest. A model neither names (or every model, when the catalog
 * read failed) keeps its id: nothing is made up.
 */
export function catalogNames<T extends { id: string; name: string }>(
  listed: T[],
  catalog: ReadonlyMap<string, { name?: string }>,
  exact = true,
) {
  // A catalog's name is as short as a proxy label; the id says the version, size and date it leaves out. The last
  // good list's names are already exact, so they are taken as they are.
  const named = listed.map((model) => {
    if (model.name !== model.id) return model
    const name = catalog.get(model.id)?.name ?? model.id
    return { ...model, name: exact ? exactName(model.id, name) : name }
  })
  const names = uniqueNames(named)
  return named.map((model, index) => ({ ...model, name: names[index] }))
}
