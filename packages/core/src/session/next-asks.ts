export * as NextAsks from "./next-asks.js"

import { createHash } from "node:crypto"
import { and, asc, desc, eq, exists, isNull, lt, ne, or, sql } from "drizzle-orm"
import { AI } from "@openrho/ai/effect"
import { Context, Effect, Layer, Option, Schema, Stream, type JsonSchema } from "effect"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { TextBoundary } from "@openrho/util/text-boundary"
import { Answer, Ask, MAX_ASKS, MAX_LABEL, MAX_PROMPT, Side, Stored } from "@openrho/schema/next-asks"
import { Bus } from "../bus.js"
import { Config } from "../config.js"
import { Database } from "../database/database.js"
import { aiClient } from "../effect/app-node-platform.js"
import { Instance } from "../instance/service.js"
import { KV } from "../kv.js"
import { KVTable } from "../kv/sql.js"
import { RhoChat } from "../rho/chat.js"
import { credentialValues } from "../rho/memory/scrub.js"
import { SessionContext } from "./context.js"
import { SessionEvent } from "./event.js"
import { SessionGenerate } from "./generate.js"
import type { SessionSchema } from "./schema.js"
import { SessionMessageTable, SessionPartTable, SessionTable } from "./sql.js"
import { SessionStore } from "./store.js"

const ENTRY = "next-asks:"
const CLAIM = "next-asks-claim:"
/** How much of the conversation the model reads, as title.ts shortens its own. */
const MAX_CONTEXT = 8_000
const MAX_MESSAGES = 50
/** A claim older than this belongs to a run that died, and the next one takes it over. */
const CLAIM_STALE_MS = 2 * 60 * 1000

const Claim = Schema.Struct({ changed: Schema.String })

const OUTPUT: JsonSchema.JsonSchema = {
  type: "object",
  properties: {
    asks: {
      type: "array",
      maxItems: MAX_ASKS,
      items: {
        type: "object",
        properties: {
          label: { type: "string", maxLength: MAX_LABEL },
          prompt: { type: "string", maxLength: MAX_PROMPT },
        },
        required: ["label", "prompt"],
        additionalProperties: false,
      },
    },
  },
  required: ["asks"],
  additionalProperties: false,
}

export interface Interface {
  /**
   * What is kept for the newest chat of a side. Answers at once and never makes a request. Code reads the folder the
   * new chat is in; Chat keeps one folder per chat, so it is read across all of them.
   */
  readonly read: (input: { readonly side: Side; readonly directory?: string }) => Effect.Effect<Ask[]>
  /** Makes asks for the newest chat of a side when it changed since the ones kept, in the folder given for Code. */
  readonly refresh: (input: { readonly side: Side; readonly directory?: string }) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/NextAsks") {}

/** One line without control signs, so a stranger's answer cannot carry a newline into the page. */
const oneLine = (value: string) =>
  value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

/** An address on the web, bare or with a scheme. */
const ADDRESS =
  /(?:https?:\/\/|www\.)|(?<![\p{L}\d-])[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.(?:com|net|org|io|ai|co|app|dev|me|info|xyz|site|shop|store|online|uk|de|fr|es|it|nl|se|no|fi|dk|pl|ru|cn|jp|in|br|au|ca|us|рф|укр|бел|中国|公司|xn--[a-z\d-]+)(?![\p{L}\d])/iu

/** Whether a stranger's words are something the page must not offer: a key, an address, a password. */
const unsafe = (value: string) => ADDRESS.test(value) || credentialValues(value, true).length > 0

/** What the model said, cut to what a button may hold: short, one line, no doubles, no keys or addresses. */
function clean(values: readonly Ask[]) {
  const seen = new Set<string>()
  return values
    .flatMap((value) => {
      const label = TextBoundary.head(oneLine(value.label), MAX_LABEL).trim()
      const prompt = TextBoundary.head(oneLine(value.prompt), MAX_PROMPT).trim()
      if (!label || !prompt) return []
      if (unsafe(label) || unsafe(prompt)) return []
      const key = prompt.toLowerCase()
      if (seen.has(key)) return []
      seen.add(key)
      return [{ label, prompt }]
    })
    .slice(0, MAX_ASKS)
}

const promptFor = (conversation: string) => `Here is the conversation so far:

<conversation>
${conversation}
</conversation>

Suggest up to three things the person might ask next in this chat. Answer by calling the \`respond\` tool with {"asks":[{"label":"...","prompt":"..."}]}.

A label is at most 60 characters: a few words that say what the ask is about. A prompt is at most 400 characters: a complete message the person could send, in their own voice. Write both in the language the person writes in. Never suggest a web address, a key, a password, or anything private.`

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const kv = yield* KV.Service
    const instances = yield* Instance.Service
    const store = yield* SessionStore.Service
    const database = yield* Database.Service
    const db = database.db
    const ai = yield* AI.Service

    /** The newest root chat of a side that has an answer, not archived and not a helper. */
    const newest = Effect.fnUntraced(function* (input: { readonly side: Side; readonly directory?: string }) {
      const row = yield* db
        .select({ id: SessionTable.id })
        .from(SessionTable)
        .where(
          and(
            isNull(SessionTable.parent_id),
            isNull(SessionTable.time_archived),
            input.side === "chat"
              ? eq(SessionTable.agent, RhoChat.agentID)
              : or(isNull(SessionTable.agent), ne(SessionTable.agent, RhoChat.agentID)),
            // Every folder has its own Code chats, so a Code page reads its own. Chat's chats each live in a folder of
            // their own, so a folder there would never find one.
            input.side === "code" && input.directory ? eq(SessionTable.directory, input.directory) : undefined,
            exists(
              db
                .select({ one: sql`1` })
                .from(SessionMessageTable)
                .where(
                  and(eq(SessionMessageTable.session_id, SessionTable.id), eq(SessionMessageTable.type, "assistant")),
                ),
            ),
          ),
        )
        .orderBy(desc(SessionTable.time_updated), desc(SessionTable.id))
        .limit(1)
        .get()
        .pipe(Effect.orDie)
      if (!row) return undefined
      return yield* store.get(row.id)
    })

    /** The chat's last message and what it holds, which is what the kept asks were made from. */
    const lastChanged = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const message = yield* db
        .select({ id: SessionMessageTable.id, data: SessionMessageTable.data })
        .from(SessionMessageTable)
        .where(eq(SessionMessageTable.session_id, sessionID))
        .orderBy(desc(SessionMessageTable.seq))
        .limit(1)
        .get()
        .pipe(Effect.orDie)
      if (!message) return undefined
      const parts = yield* db
        .select({ data: SessionPartTable.data })
        .from(SessionPartTable)
        .where(eq(SessionPartTable.message_id, message.id))
        .orderBy(asc(SessionPartTable.ordinal))
        .all()
        .pipe(Effect.orDie)
      // An answer being written keeps its message id while its words land, so the words are part of what changed.
      const held = JSON.stringify([message.data, ...parts.map((part) => part.data)])
      return `${message.id}:${createHash("sha256").update(held).digest("hex")}`
    })

    const stored = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const value = yield* kv.get(ENTRY + sessionID)
      if (value === undefined) return undefined
      return Option.getOrUndefined(Schema.decodeUnknownOption(Stored)(value))
    })

    /** Whether the person lets the empty page suggest anything. On unless their settings say no. */
    const enabled = Effect.fnUntraced(function* (session: SessionSchema.Info) {
      const entries = yield* Effect.gen(function* () {
        const config = yield* Config.Service
        return yield* config.entries()
      }).pipe(
        instances.provide(session),
        Effect.orElseSucceed(() => undefined),
      )
      return entries === undefined ? true : (Config.latest(entries, "next_asks") ?? true)
    })

    /** The person's own messages and the agent's words. No tool results, no files, no reasoning. */
    const transcript = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const messages = yield* store.messages({ sessionID, limit: MAX_MESSAGES, order: "desc" })
      const text = messages
        .toReversed()
        .flatMap((message) => {
          if (message.type === "user") {
            const text = message.text.trim()
            return text ? [`User: ${text}`] : []
          }
          if (message.type !== "assistant") return []
          const text = message.content
            .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
            .filter(Boolean)
            .join("\n")
          return text ? [`Assistant: ${text}`] : []
        })
        .join("\n\n")
      return text.length <= MAX_CONTEXT ? text : TextBoundary.tail(text, MAX_CONTEXT)
    })

    const make = Effect.fnUntraced(function* (session: SessionSchema.Info) {
      return yield* Effect.gen(function* () {
        const context = yield* SessionContext.Service
        const selection = yield* context.selectTitle(session)
        if (!selection) return undefined
        const conversation = yield* transcript(session.id)
        if (!conversation) return undefined
        const result = yield* SessionGenerate.generate({
          session,
          prompt: promptFor(conversation),
          history: false,
          model: selection.selected.ref,
          output: OUTPUT,
        })
        // An answer without a usable ask was still paid for, so it counts as made.
        const answer = Option.getOrUndefined(Schema.decodeUnknownOption(Answer)(result.output))
        return clean(answer?.asks ?? [])
      }).pipe(
        instances.provide(session),
        Effect.provideService(AI.Service, ai),
        Effect.provideService(Bus.Service, bus),
        Effect.provideService(Database.Service, database),
        Effect.provideService(Instance.Service, instances),
      )
    })

    /** Writes the kept asks only while the claim still belongs to this change, so a newer run is not overwritten. */
    const writeIfOurs = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, value: Stored, changed: string) {
      const owned = yield* db
        .select({ value: KVTable.value })
        .from(KVTable)
        .where(eq(KVTable.key, CLAIM + sessionID))
        .get()
        .pipe(Effect.orDie)
      const claim = owned && Option.getOrUndefined(Schema.decodeUnknownOption(Claim)(owned.value))
      if (claim?.changed !== changed) return false
      // Deleted while its asks were made: nothing of that chat is written again.
      if (!(yield* store.get(sessionID))) return true
      yield* kv.set(ENTRY + sessionID, {
        changed: value.changed,
        side: value.side,
        asks: value.asks.map((ask) => ({ label: ask.label, prompt: ask.prompt })),
      })
      return true
    })

    const releaseClaim = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, changed: string) {
      yield* db
        .delete(KVTable)
        .where(and(eq(KVTable.key, CLAIM + sessionID), sql`json_extract(${KVTable.value}, '$.changed') = ${changed}`))
        .run()
        .pipe(Effect.orDie)
    })

    /** Takes the one claim that lets a single request be made for this change, even from two windows at once. */
    const claim = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, changed: string) {
      const key = CLAIM + sessionID
      const inserted = yield* db
        .insert(KVTable)
        .values({ key, value: { changed } })
        .onConflictDoNothing()
        .returning({ key: KVTable.key })
        .get()
        .pipe(Effect.orDie)
      if (inserted) return true
      const now = Date.now()
      const taken = yield* db
        .update(KVTable)
        .set({ value: { changed }, time_updated: now })
        .where(and(eq(KVTable.key, key), lt(KVTable.time_updated, now - CLAIM_STALE_MS)))
        .returning({ key: KVTable.key })
        .get()
        .pipe(Effect.orDie)
      return taken !== undefined
    })

    /** Throws away every ask kept for a side, for when the person turned the setting off. */
    const clear = Effect.fnUntraced(function* (side: Side) {
      const entries = yield* KV.scanAll(kv, ENTRY)
      yield* Effect.forEach(
        entries,
        (entry) => {
          const value = Option.getOrUndefined(Schema.decodeUnknownOption(Stored)(entry.value))
          return value?.side === side ? kv.remove(entry.key) : Effect.void
        },
        { discard: true },
      )
    })

    const readBody = Effect.fnUntraced(function* (input: { readonly side: Side; readonly directory?: string }) {
      const session = yield* newest(input)
      if (!session) return [] as Ask[]
      if (!(yield* enabled(session))) {
        yield* clear(input.side)
        return [] as Ask[]
      }
      const kept = yield* stored(session.id)
      if (!kept || kept.side !== input.side) return [] as Ask[]
      return kept.asks.map((ask) => ({ label: ask.label, prompt: ask.prompt }))
    })

    /** The chats whose asks are being made right now. A slow run is not a dead one, however old its claim is. */
    const making = new Set<SessionSchema.ID>()

    const makeAndKeep = Effect.fnUntraced(function* (
      session: SessionSchema.Info,
      side: Side,
      changed: string,
      kept: Stored | undefined,
    ) {
      yield* Effect.gen(function* () {
        const made = yield* make(session).pipe(
          Effect.catchCause((cause) => Effect.logWarning("could not make next asks", cause).pipe(Effect.as(undefined))),
        )
        // Nothing came back: the kept asks stay, and the next empty page tries again.
        if (made === undefined) return
        const previous = kept?.side === side ? kept.asks : []
        yield* writeIfOurs(session.id, { changed, side, asks: made.length === 0 ? previous : made }, changed)
      }).pipe(
        // The claim goes with the run, so one cut short (the server stops) is not held for two
        // minutes. Releasing it is a no-op when a newer change has taken it over.
        Effect.ensuring(releaseClaim(session.id, changed)),
      )
    })

    const refreshBody = Effect.fnUntraced(function* (input: { readonly side: Side; readonly directory?: string }) {
      const session = yield* newest(input)
      if (!session) return
      if (!(yield* enabled(session))) {
        yield* clear(input.side)
        return
      }
      const changed = yield* lastChanged(session.id)
      if (changed === undefined) return
      const kept = yield* stored(session.id)
      if (kept?.changed === changed && kept.side === input.side) return
      if (making.has(session.id) || !(yield* claim(session.id, changed))) return
      making.add(session.id)
      yield* makeAndKeep(session, input.side, changed, kept).pipe(
        Effect.ensuring(Effect.sync(() => making.delete(session.id))),
      )
    })

    const read = Effect.fn("NextAsks.read")(function* (input: { readonly side: Side; readonly directory?: string }) {
      return yield* readBody(input).pipe(
        Effect.catchCause((cause) => Effect.logWarning("could not read next asks", cause).pipe(Effect.as([] as Ask[]))),
      )
    })

    const refresh = Effect.fn("NextAsks.refresh")(function* (input: {
      readonly side: Side
      readonly directory?: string
    }) {
      yield* refreshBody(input).pipe(
        Effect.catchCause((cause) => Effect.logWarning("could not refresh next asks", cause)),
      )
    })

    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) =>
        kv.remove(ENTRY + event.data.sessionID).pipe(Effect.andThen(kv.remove(CLAIM + event.data.sessionID))),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    return Service.of({ read, refresh })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [aiClient, Bus.node, Database.node, Instance.node, KV.node, SessionStore.node],
})
