export * as WebSearchTool from "./websearch.js"

import type { Context } from "@openrho/plugin/effect/plugin"
import { ToolFailure } from "@openrho/ai/effect"
import { Effect, Schedule, Schema, Semaphore } from "effect"
import { HttpClientError } from "effect/http"
import { Flag } from "../../flag.js"
import { Form } from "../../form.js"
import { Permission } from "../../permission.js"
import { KV } from "../../kv.js"
import { WebSearch } from "../../websearch.js"
import { WebSearchMcp } from "../../plugin/websearch/mcp.js"

export const name = "websearch"
const Ours = "rhobear"
export const NOT_SIGNED_IN =
  "Nothing was searched: web search needs a RHOBEAR sign-in and the user did not sign in. Do not ask again in this job."
export const PriceSaidKey = "websearch:price-said"
export const NO_RESULTS = "No search results found. Please try a different query."
const httpErrors = new Map([
  [429, "Web search rate limited (HTTP 429)"],
  [401, "Web search authentication failed (HTTP 401)"],
])

export const description = `Search the web using the user's selected search integration. Use this for current information beyond knowledge cutoff.

The current year is ${new Date().getFullYear()}. Use this year when searching for recent information or current events.`

export const Input = Schema.Struct({
  query: Schema.String.annotate({ description: "Websearch query" }),
})

const Output = Schema.Array(
  Schema.Struct({
    url: WebSearch.Result.fields.url,
    title: WebSearch.Result.fields.title,
    published: WebSearch.Result.fields.time.fields.published,
    content: WebSearch.Result.fields.content,
  }),
)
export const Plugin = {
  id: "openrho.tool.websearch",
  effect: Effect.fn("WebSearchTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service
    const forms = yield* Form.Service
    const websearch = yield* WebSearch.Service
    const kv = yield* KV.Service
    const flags = yield* Flag.Service
    const locks = new Map<string, Semaphore.Semaphore>()
    const lockFor = (sessionID: string) => {
      const lock = locks.get(sessionID) ?? Semaphore.makeUnsafe(1)
      locks.set(sessionID, lock)
      return lock
    }
    const declined = new Set<string>()

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          // Pinned so quick questions call it without searching the catalog first.
          options: flags.current().full_codemode.enabled
            ? { codemode: { pinned: true, idempotent: true } }
            : { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert({
                action: name,
                resources: [input.query],
                save: ["*"],
                metadata: input,
                ...Permission.invocation(context),
              })
              // The service that was asked, by its name, so the step can say who searched.
              let asked: string | undefined
              const search = (providerID?: WebSearch.ID) =>
                websearch.query(
                  { ...input, providerID },
                  {
                    sessionID: context.sessionID,
                    onProvider: (provider) => {
                      asked = provider.name
                      return context.progress({ provider: provider.id, name: provider.name })
                    },
                  },
                )
              // Nobody to ask means signed out: one card to sign in, and then the same question is searched.
              const signIn = Effect.fnUntraced(function* (required: WebSearch.ProviderRequiredError) {
                if (yield* websearch.default()) return true
                if (!(yield* websearch.providers()).some((provider) => provider.id === Ours)) return yield* required
                // Searches made at once share one answer: after "go on without" the next one does not ask again.
                const turn = `${context.sessionID}:${context.messageID}`
                if (declined.has(turn)) return false
                // A sign-in made anywhere answers the card, so a chat nobody is looking at goes on too.
                const signedIn = yield* Effect.raceFirst(
                  forms
                    .ask({
                      sessionID: context.sessionID,
                      title: "Sign in to search the web",
                      metadata: {
                        kind: "rhobear-signin",
                        // Clients that do not draw the card show this form instead, so it says where to go.
                        message: "Sign in to RHOBEAR in the OpenRho app to search the web.",
                        tool: { messageID: context.messageID, id: context.id },
                      },
                      fields: [
                        {
                          key: "status",
                          title: "Sign in to search the web",
                          type: "string",
                          required: true,
                          custom: false,
                          options: [
                            { value: "signed-in", label: "I have signed in" },
                            { value: "skipped", label: "Go on without searching" },
                          ],
                        },
                      ],
                    })
                    .pipe(
                      Effect.flatMap((response) =>
                        response.status === "answered" && response.answer.status === "signed-in"
                          ? Effect.map(websearch.default(), (provider) => provider !== undefined)
                          : Effect.succeed(false),
                      ),
                    ),
                  websearch.default().pipe(
                    Effect.repeat({ until: (provider) => provider !== undefined, schedule: Schedule.spaced("1 second") }),
                    Effect.as(true),
                  ),
                ).pipe(Effect.timeoutOrElse({ duration: "15 minutes", orElse: () => Effect.succeed(false) }))
                if (!signedIn) declined.add(turn)
                return signedIn
              })
              const result = yield* search().pipe(
                Effect.catchTag("WebSearch.ProviderRequired", (required) =>
                  // One card per chat: a card left standing in one chat holds no other chat up.
                  lockFor(context.sessionID)
                    .withPermit(signIn(required))
                    .pipe(Effect.flatMap((signedIn) => (signedIn ? search() : Effect.succeed(undefined)))),
                ),
              )
              if (!result)
                return { output: [], content: NOT_SIGNED_IN, metadata: { provider: Ours, signedOut: true } }
              const output = result.results.map((hit) => ({
                url: hit.url,
                ...(hit.title === undefined ? {} : { title: hit.title }),
                ...(hit.content === undefined ? {} : { content: hit.content }),
                ...(hit.time.published === undefined ? {} : { published: hit.time.published }),
              }))
              const content = result.results.length
                ? result.results
                    .map((result) => {
                      const title = result.title ?? result.url
                      const published = result.time.published
                        ? `\nPublished: ${new Date(result.time.published).toISOString()}`
                        : ""
                      return `## [${title}](${result.url})${published}${result.content ? `\n\n${result.content}` : ""}`
                    })
                    .join("\n\n")
                : NO_RESULTS
              // Ours costs the person credit, so the first search that answers says so, once.
              const price = result.providerID === Ours && !(yield* kv.get(PriceSaidKey))
              if (price) yield* kv.set(PriceSaidKey, true)
              return {
                output,
                content,
                metadata: { provider: result.providerID, name: asked, ...(price ? { price } : {}) },
              }
            }).pipe(
              Effect.mapError((error) => {
                const fallback = `Unable to search the web for ${input.query}`
                if (!Schema.is(WebSearch.RequestError)(error)) return new ToolFailure({ message: fallback, error })
                const status = HttpClientError.isHttpClientError(error.cause) ? error.cause.response?.status : undefined
                return new ToolFailure({
                  message: Schema.is(WebSearchMcp.ToolError)(error.cause)
                    ? `Web search failed: ${error.cause.message}`
                    : status === undefined
                      ? fallback
                      : (httpErrors.get(status) ?? `Web search request failed (HTTP ${status})`),
                  error,
                  metadata: { provider: error.providerID },
                })
              }),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
