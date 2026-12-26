export * as QuestionList from "./question-list.js"

import { and, desc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm"
import { Clock, Context, Effect, Layer, Schema } from "effect"
import { QuestionList } from "@openrho/schema/question-list"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { QuestionTable } from "./question-list/sql.js"
import type { SessionSchema } from "./session/schema.js"
import { SessionTable } from "./session/sql.js"

export const { ID } = QuestionList
export type ID = QuestionList.ID
export type Row = QuestionList.Row

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("QuestionList.NotFoundError", {
  id: QuestionList.ID,
}) {}

/** The row is not the one that was answered any more. */
export class ChangedError extends Schema.TaggedError<ChangedError>()("QuestionList.ChangedError", {
  row: QuestionList.Row,
}) {}

export interface Asked {
  readonly words: string
  readonly why?: string
  readonly advice?: string
  readonly choices?: ReadonlyArray<QuestionList.Choice>
  readonly multiple?: boolean
  /** Left out: it can be answered in the list. */
  readonly here?: boolean
}

export interface Settled {
  readonly answer?: ReadonlyArray<string>
  readonly by?: SessionSchema.ID
}

/** Keeps the questions. What reaches a chat, and when, is `QuestionDesk`'s. */
export interface Interface {
  /** Open ones first, then the newest. A chat that is put away keeps its questions, and they are not listed. */
  readonly list: (input?: {
    readonly done?: boolean
    readonly by?: QuestionList.By
    readonly sessionID?: SessionSchema.ID
  }) => Effect.Effect<Row[]>
  readonly get: (id: ID) => Effect.Effect<Row, NotFoundError>
  /** One card of a chat: its questions, and the place each has on it. */
  readonly card: (sessionID: SessionSchema.ID, source: string) => Effect.Effect<{ part: number; row: Row }[]>
  /**
   * Keeps what a card asks. What the chat asked before is the same row, open again. `at` is when a card that stays up
   * was put there: what was asked again or answered since is newer than it, and is left alone.
   */
  readonly ask: (input: {
    readonly sessionID: SessionSchema.ID
    readonly source: string
    readonly at?: number
    /** Cards a chat waits on right now. Each keeps its own row, also when two ask the same. */
    readonly waiting?: ReadonlySet<string>
    readonly questions: ReadonlyArray<Asked>
  }) => Effect.Effect<void>
  /** The person's own, one row for each different question. */
  readonly save: (questions: ReadonlyArray<string>) => Effect.Effect<Row[]>
  /** An answer to the revision the person saw, kept until its chat has it. */
  readonly answer: (input: {
    readonly id: ID
    readonly revision: number
    readonly answer: ReadonlyArray<string>
  }) => Effect.Effect<Row, NotFoundError | ChangedError>
  /** When these answers first went out, noted before they do: sent again after a sudden end, they keep that time. */
  readonly sending: (ids: ReadonlyArray<ID>) => Effect.Effect<number>
  /** The asker has it. Without an answer the row says only that it was asked. */
  readonly done: (ids: ReadonlyArray<ID>, settled?: Settled) => Effect.Effect<void>
  readonly remove: (ids: ReadonlyArray<ID>) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/QuestionList") {}

export const key = (words: string) => words.replace(/\s+/g, " ").trim().toLowerCase()

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    const bus = yield* Bus.Service
    const changed = bus.publish(QuestionList.Event.Updated, {}).pipe(Effect.asVoid)

    const rows = Effect.fnUntraced(function* (where: SQL | undefined, limit?: number) {
      const found = yield* db
        .select({
          question: QuestionTable,
          title: SessionTable.title,
          directory: SessionTable.directory,
        })
        .from(QuestionTable)
        .leftJoin(SessionTable, eq(SessionTable.id, QuestionTable.session_id))
        .where(where)
        .orderBy(
          sql`case ${QuestionTable.state} when 'open' then 0 when 'saved' then 1 else 2 end`,
          desc(QuestionTable.time_asked),
          QuestionTable.source,
          QuestionTable.part,
          QuestionTable.id,
        )
        .limit(limit ?? -1)
        .all()
        .pipe(Effect.orDie)
      const helpers = [...new Set(found.flatMap(({ question }) => question.answered_by ?? []))]
      const titles = new Map(
        helpers.length === 0
          ? []
          : (yield* db
              .select({ id: SessionTable.id, title: SessionTable.title })
              .from(SessionTable)
              .where(inArray(SessionTable.id, helpers))
              .all()
              .pipe(Effect.orDie)).map((chat) => [chat.id, chat.title] as const),
      )
      return found.map(({ question: row, title, directory }) => {
        const answeredTitle = row.answered_by ? titles.get(row.answered_by) : undefined
        const info: Row = {
          id: row.id,
          revision: row.revision,
          state: row.state,
          by: row.by,
          ...(row.session_id ? { sessionID: row.session_id } : {}),
          ...(title ? { title } : {}),
          ...(directory ? { directory } : {}),
          words: row.words,
          ...(row.why ? { why: row.why } : {}),
          ...(row.advice ? { advice: row.advice } : {}),
          ...(row.choices?.length ? { choices: row.choices } : {}),
          multiple: row.multiple,
          ownWords: row.here,
          here: row.here,
          ...(row.source ? { group: row.source } : {}),
          ...(row.answer ? { answer: row.answer } : {}),
          ...(row.answered_by
            ? { answeredBy: { sessionID: row.answered_by, ...(answeredTitle ? { title: answeredTitle } : {}) } }
            : {}),
          time: {
            asked: row.time_asked,
            changed: row.time_updated,
            ...(row.time_answered === null ? {} : { answered: row.time_answered }),
          },
        }
        return { part: row.part, row: info }
      })
    })

    const get = Effect.fn("QuestionList.get")(function* (id: ID) {
      const [found] = yield* rows(eq(QuestionTable.id, id), 1)
      return found?.row ?? (yield* new NotFoundError({ id }))
    })

    const again = (now: number) => ({
      revision: sql`${QuestionTable.revision} + 1`,
      state: "open" as const,
      answer: null,
      answered_by: null,
      time_answered: null,
      time_asked: now,
      time_updated: now,
    })

    return Service.of({
      list: Effect.fn("QuestionList.list")((input) =>
        rows(
          and(
            input?.done ? undefined : ne(QuestionTable.state, "done"),
            input?.by ? eq(QuestionTable.by, input.by) : undefined,
            input?.sessionID ? eq(QuestionTable.session_id, input.sessionID) : undefined,
            or(isNull(QuestionTable.session_id), isNull(SessionTable.time_archived)),
          ),
        ).pipe(Effect.map((found) => found.map(({ row }) => row))),
      ),
      get,
      card: Effect.fn("QuestionList.card")((sessionID, source) =>
        rows(and(eq(QuestionTable.session_id, sessionID), eq(QuestionTable.source, source))),
      ),
      ask: Effect.fn("QuestionList.ask")(function* ({ sessionID, source, at, waiting, questions }) {
        const now = at ?? (yield* Clock.currentTimeMillis)
        const wrote = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              let wrote = false
              // Two alike on one card are two questions: each needs its answer.
              const seen = new Map<string, number>()
              for (const [part, asked] of questions.entries()) {
                const words = key(asked.words)
                const row = Effect.fnUntraced(function* (times: number) {
                  const words_key = times === 0 ? words : `${words}\n${times}`
                  const same = yield* tx
                    .select({ asked: QuestionTable.time_asked, source: QuestionTable.source })
                    .from(QuestionTable)
                    .where(and(eq(QuestionTable.session_id, sessionID), eq(QuestionTable.words_key, words_key)))
                    .get()
                  return { times, words_key, same }
                })
                let found = yield* row(seen.get(words) ?? 0)
                while (found.same?.source && found.same.source !== source && waiting?.has(found.same.source))
                  found = yield* row(found.times + 1)
                seen.set(words, found.times + 1)
                const { words_key, same } = found
                if (same && at !== undefined && same.asked >= at) continue
                wrote = true
                const card = {
                  source,
                  part,
                  words: asked.words,
                  why: asked.why ?? null,
                  advice: asked.advice ?? null,
                  choices: asked.choices ? [...asked.choices] : null,
                  multiple: asked.multiple ?? false,
                  here: asked.here ?? true,
                }
                yield* tx
                  .insert(QuestionTable)
                  .values({
                    id: ID.create(),
                    state: "open",
                    by: "chat",
                    session_id: sessionID,
                    words_key,
                    ...card,
                    time_asked: now,
                    time_created: now,
                    time_updated: now,
                  })
                  .onConflictDoUpdate({
                    target: [QuestionTable.session_id, QuestionTable.words_key],
                    set: { ...card, ...again(now) },
                  })
                  .run()
              }
              return wrote
            }),
          )
          .pipe(Effect.orDie)
        if (wrote) yield* changed
      }),
      save: Effect.fn("QuestionList.save")(function* (questions) {
        const now = yield* Clock.currentTimeMillis
        const wanted = new Map(
          questions.map((words) => words.trim()).flatMap((words) => (words ? [[key(words), words]] : [])),
        )
        const ids = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const ids: ID[] = []
              for (const [words_key, words] of wanted) {
                const same = yield* tx
                  .select({ id: QuestionTable.id, state: QuestionTable.state })
                  .from(QuestionTable)
                  .where(and(isNull(QuestionTable.session_id), eq(QuestionTable.words_key, words_key)))
                  .get()
                if (same?.state === "done")
                  yield* tx.update(QuestionTable).set(again(now)).where(eq(QuestionTable.id, same.id)).run()
                const id = same?.id ?? ID.create()
                if (!same)
                  yield* tx
                    .insert(QuestionTable)
                    .values({
                      id,
                      state: "open",
                      by: "person",
                      words,
                      words_key,
                      time_asked: now,
                      time_created: now,
                      time_updated: now,
                    })
                    .run()
                ids.push(id)
              }
              return ids
            }),
          )
          .pipe(Effect.orDie)
        if (ids.length > 0) yield* changed
        const saved = new Map((yield* rows(inArray(QuestionTable.id, ids))).map(({ row }) => [row.id, row]))
        return ids.flatMap((id) => saved.get(id) ?? [])
      }),
      answer: Effect.fn("QuestionList.answer")(function* ({ id, revision, answer }) {
        const now = yield* Clock.currentTimeMillis
        const written = yield* db
          .update(QuestionTable)
          .set({
            revision: revision + 1,
            state: "saved",
            answer: [...answer],
            answered_by: null,
            time_answered: now,
            time_updated: now,
          })
          .where(and(eq(QuestionTable.id, id), eq(QuestionTable.revision, revision)))
          .returning({ id: QuestionTable.id })
          .get()
          .pipe(Effect.orDie)
        const row = yield* get(id)
        if (!written) return yield* new ChangedError({ row })
        yield* changed
        return row
      }),
      sending: Effect.fn("QuestionList.sending")(function* (ids) {
        const found = yield* db
          .select({ answered: QuestionTable.time_answered, changed: QuestionTable.time_updated })
          .from(QuestionTable)
          .where(inArray(QuestionTable.id, [...ids]))
          .all()
          .pipe(Effect.orDie)
        const changed = Math.max(...found.map((row) => row.changed))
        // An answer is written with both times alike.
        if (found.every((row) => row.answered !== null && row.changed > row.answered)) return changed
        const now = Math.max(yield* Clock.currentTimeMillis, changed + 1)
        yield* db
          .update(QuestionTable)
          .set({ time_updated: now })
          .where(inArray(QuestionTable.id, [...ids]))
          .run()
          .pipe(Effect.orDie)
        return now
      }),
      done: Effect.fn("QuestionList.done")(function* (ids, settled) {
        if (ids.length === 0) return
        const now = yield* Clock.currentTimeMillis
        const written = yield* db
          .update(QuestionTable)
          .set({
            revision: sql`${QuestionTable.revision} + 1`,
            state: "done",
            ...(settled?.answer ? { answer: [...settled.answer] } : {}),
            ...(settled?.by ? { answered_by: settled.by } : {}),
            time_answered: settled?.answer ? now : sql`coalesce(${QuestionTable.time_answered}, ${now})`,
            time_updated: now,
          })
          .where(and(inArray(QuestionTable.id, [...ids]), ne(QuestionTable.state, "done")))
          .returning({ id: QuestionTable.id })
          .all()
          .pipe(Effect.orDie)
        if (written.length > 0) yield* changed
      }),
      remove: Effect.fn("QuestionList.remove")(function* (ids) {
        if (ids.length === 0) return
        yield* db
          .delete(QuestionTable)
          .where(inArray(QuestionTable.id, [...ids]))
          .run()
          .pipe(Effect.orDie)
        yield* changed
      }),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, Bus.node] })
