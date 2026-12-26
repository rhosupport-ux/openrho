export * as QuestionDesk from "./desk.js"

import { createHash } from "node:crypto"
import { Context, Effect, Layer, Option, Schema, Semaphore, Stream } from "effect"
import { ForYou } from "@openrho/schema/for-you"
import { Form } from "@openrho/schema/form"
import { Permission } from "@openrho/schema/permission"
import { QuestionList as Question } from "@openrho/schema/question-list"
import { SessionEvent } from "@openrho/schema/session-event"
import { SessionMessage } from "@openrho/schema/session-message"
import { asksSecret } from "@openrho/util/asks-secret"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { sql } from "drizzle-orm"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { Form as Forms } from "../form.js"
import { Instance } from "../instance/service.js"
import { QuestionList } from "../question-list.js"
import { credentialValues, redact } from "../rho/memory/scrub.js"
import { Session } from "../session.js"
import { SessionLetter } from "../session/letter.js"
import { SessionTable } from "../session/sql.js"
import { QuestionLetter } from "./letter.js"

export class RefusedError extends Schema.TaggedError<RefusedError>()("QuestionDesk.RefusedError", {
  message: Schema.String,
}) {}

export class InvalidError extends Schema.TaggedError<InvalidError>()("QuestionDesk.InvalidError", {
  message: Schema.String,
}) {}

/** Puts what is asked on the list, and takes what is answered there to the chat that asks. */
export interface Interface {
  readonly list: (input?: { readonly done?: boolean }) => Effect.Effect<Question.Row[]>
  readonly answer: (input: {
    readonly id: Question.ID
    readonly revision: number
    readonly answer: ReadonlyArray<string>
  }) => Effect.Effect<
    Question.Row,
    QuestionList.NotFoundError | QuestionList.ChangedError | RefusedError | InvalidError
  >
  readonly remove: (id: Question.ID) => Effect.Effect<void, QuestionList.NotFoundError | RefusedError>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/QuestionDesk") {}

/** A question card that a chat waits on right now. */
interface Card {
  /** The one that asked, which can be a helper. */
  readonly asker: Session.ID
  readonly chat: Session.ID
  readonly fields: Form.Fields
}

// What the question tool tells the agent to write behind its own pick.
const recommended = /\(recommended\)\s*$/i

/** Takes one of its own answers and nothing else: a yes to something, which only its chat may take. */
const closed = (field: Form.Field) =>
  (field.type === "string" || field.type === "multiselect") && !!field.options?.length && !field.custom

/**
 * What of a question may stand in the table. One that wants a secret, or holds one, is answered in its chat: its choices
 * can be passwords, so none is kept, and a key in its words is blacked out.
 */
const written = (question: Omit<QuestionList.Asked, "here" | "multiple">, heading?: string, labels: string[] = []) => {
  const words = [question.words, question.why ?? "", heading ?? ""]
  const choices = (question.choices ?? []).flatMap((choice) => [choice.label, choice.detail ?? ""])
  const secret =
    words.some(asksSecret) || [...words, ...choices, ...labels].some((text) => credentialValues(text, true).length > 0)
  const safe = (text: string) => redact(text, credentialValues(text, true))
  return {
    words: safe(question.words),
    ...(question.why ? { why: safe(question.why) } : {}),
    ...(question.choices && !secret ? { choices: question.choices } : {}),
    ...(question.advice && !secret ? { advice: question.advice } : {}),
    here: !secret,
  }
}

const asked = (field: Form.Field, why: unknown): QuestionList.Asked => {
  const options = field.type === "string" || field.type === "multiselect" ? (field.options ?? []) : []
  const safe = written(
    {
      words: field.description || field.title || field.key,
      ...(typeof why === "string" && why.trim() ? { why } : {}),
      ...(options.length > 0
        ? {
            choices: options.map((option) => ({
              label: option.value,
              ...(option.description ? { detail: option.description } : {}),
            })),
          }
        : {}),
      ...(options[0] && recommended.test(options[0].label) ? { advice: options[0].value } : {}),
    },
    field.title,
    options.map((option) => option.label),
  )
  return {
    ...safe,
    multiple: field.type === "multiselect",
    // A number, a yes-or-no with conditions or a page to open needs its own card.
    here:
      safe.here && (field.type === "string" || field.type === "multiselect") && !field.when?.length && !closed(field),
  }
}

const cardOf = Schema.decodeUnknownOption(ForYou.Card)

/**
 * The same answers are the same message, so one that goes out again after a sudden end is not a second one. Ids are in
 * the order of their time, which undoing a chat goes by: it is when they go out, behind all that is there already.
 */
const letterID = (rows: ReadonlyArray<Question.Row>, time: number) => {
  const answers = createHash("sha256").update(rows.map((row) => `${row.id}:${row.revision}`).join())
  return SessionMessage.ID.make(
    `msg_${(BigInt(time) * 0x1000n + 0xfffn).toString(16).slice(-12).padStart(12, "0")}${answers.digest("hex").slice(0, 14)}`,
  )
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const questions = yield* QuestionList.Service
    const sessions = yield* Session.Service
    const instances = yield* Instance.Service
    const bus = yield* Bus.Service
    const { db } = yield* Database.Service
    /** One at a time, so two devices cannot both take the last answer of a card to its chat. */
    const turn = yield* Semaphore.make(1)
    const cards = new Map<string, Card>()
    /** What only its chat can take, such as a yes to a command. It ends with the wait, so it is never written down. */
    const elsewhere = new Map<string, Question.Row & { readonly asker: Session.ID }>()
    const changed = bus.publish(Question.Event.Updated, {}).pipe(Effect.asVoid)

    const topLevel = Effect.fnUntraced(function* (sessionID: Session.ID) {
      let session = yield* sessions.get(sessionID)
      while (session.parentID) session = yield* sessions.get(session.parentID)
      return session
    })

    const waiting = Effect.fnUntraced(function* (source: string, asker: Session.ID, words: string, time: number) {
      const session = yield* topLevel(asker)
      elsewhere.set(source, {
        id: Question.ID.make(`que_${source}`),
        revision: 0,
        state: "open",
        by: "chat",
        sessionID: session.id,
        ...(session.title ? { title: session.title } : {}),
        directory: session.location.directory,
        words,
        multiple: false,
        ownWords: false,
        here: false,
        time: { asked: time, changed: time },
        asker,
      })
      yield* changed
    })

    const over = Effect.fnUntraced(function* (gone: (source: string, asker: Session.ID) => boolean) {
      const ended = [...elsewhere].filter(([source, row]) => gone(source, row.asker))
      if (ended.length === 0) return
      ended.forEach(([source]) => elsewhere.delete(source))
      yield* changed
    })

    /** Puts a card's answers into the card. */
    const give = Effect.fnUntraced(function* (
      source: string,
      card: Card,
      answers: ReadonlyArray<{ readonly part: number; readonly row: Question.Row }>,
    ) {
      const answer: Record<string, Form.Value> = {}
      for (const { part, row } of answers) {
        const field = card.fields[part]
        if (field && row.answer) answer[field.key] = field.type === "multiselect" ? [...row.answer] : row.answer[0]
      }
      const session = yield* sessions.get(card.asker)
      yield* Forms.Service.use((forms) => forms.reply({ id: Form.ID.make(source), answer })).pipe(
        instances.provide(session),
      )
    })

    /** Writes the answers into the chat, waking it when it stands still. */
    const send = Effect.fnUntraced(function* (sessionID: Session.ID, rows: ReadonlyArray<Question.Row>) {
      const ids = rows.map((row) => row.id)
      const id = letterID(rows, yield* questions.sending(ids))
      yield* sessions.prompt(
        { sessionID, id, text: QuestionLetter.write(rows), metadata: { [QuestionLetter.answersKey]: ids } },
        questions.done(ids),
      )
    })

    /** Takes a card's answers to its chat once none of its questions is open. What can't be delivered stays saved. */
    const deliver = Effect.fn("QuestionDesk.deliver")(function* (sessionID: Session.ID, source: string) {
      const rows = yield* questions.card(sessionID, source)
      const answers = rows.filter(({ row }) => row.state === "saved")
      if (answers.length === 0 || rows.some(({ row }) => row.state === "open")) return
      const card = cards.get(source)
      const outcome = card
        ? yield* give(source, card, answers).pipe(
            Effect.as("given" as const),
            // It still waits: a message would stand behind it, and the chat with it.
            Effect.catchTag("Form.InvalidAnswerError", (error) =>
              Effect.logWarning("the question card did not take the answers, they stay saved", error).pipe(
                Effect.as("refused" as const),
              ),
            ),
            Effect.catchCause((cause) =>
              Effect.logInfo("the question card is gone, the answer goes as a message", cause).pipe(
                Effect.as("gone" as const),
              ),
            ),
          )
        : "gone"
      if (outcome === "refused") return
      if (outcome === "given") return yield* questions.done(answers.map(({ row }) => row.id))
      yield* send(
        sessionID,
        answers.map(({ row }) => row),
      ).pipe(Effect.catchCause((cause) => Effect.logWarning("a saved answer could not reach its chat yet", cause)))
    })

    /** Whether the card that waits takes this answer. Asked before it is written down. */
    const fits = Effect.fnUntraced(function* (row: Question.Row, answer: ReadonlyArray<string>) {
      const shown = row.group ? cards.get(row.group) : undefined
      if (!shown || !row.group || !row.sessionID) return true
      const place = (yield* questions.card(row.sessionID, row.group)).find((item) => item.row.id === row.id)
      const field = place && shown.fields[place.part]
      if (!field) return true
      return !Forms.validateAnswer([field], { [field.key]: field.type === "multiselect" ? answer : answer[0] })
    })

    /** Answers whose card is gone, and none of whose questions is open any more. */
    const flush = Effect.fnUntraced(function* (sessionID: Session.ID) {
      const saved = (yield* questions.list({ sessionID })).filter((row) => row.state === "saved")
      const gone = new Set(saved.flatMap((row) => (row.group && !cards.has(row.group) ? [row.group] : [])))
      yield* Effect.forEach([...gone], (source) => deliver(sessionID, source), { discard: true })
    })

    const card = Effect.fnUntraced(function* (sessionID: Session.ID, metadata: Session.Info["metadata"]) {
      const shown = Option.getOrUndefined(cardOf(metadata?.[ForYou.metadataKey]))
      if (!shown?.asks || shown.sessionID !== sessionID) return
      const { id: chat } = yield* topLevel(sessionID)
      yield* questions.ask({
        sessionID: chat,
        source: shown.id,
        at: shown.time,
        waiting: new Set(cards.keys()),
        questions: [
          written({
            words: shown.title,
            ...(shown.text ? { why: shown.text } : {}),
            ...(shown.choices?.length ? { choices: shown.choices, advice: shown.choices[0].label } : {}),
          }),
        ],
      })
    })

    const form = Effect.fnUntraced(function* (info: Form.Info, time: number) {
      const asker = Schema.decodeUnknownOption(Session.ID)(info.sessionID)
      // A connector that asks outside of any chat shows its own window.
      if (Option.isNone(asker)) return
      if (info.metadata?.kind !== "question")
        return yield* waiting(info.id, asker.value, info.fields[0].title || info.title, time)
      if (info.fields.every(closed)) return yield* waiting(info.id, asker.value, info.title, time)
      const chat = (yield* topLevel(asker.value)).id
      const whys = Array.isArray(info.metadata.why) ? info.metadata.why : []
      cards.set(info.id, { asker: asker.value, chat, fields: info.fields })
      yield* questions.ask({
        sessionID: chat,
        source: info.id,
        waiting: new Set(cards.keys()),
        questions: info.fields.map((field, index) => asked(field, whys[index])),
      })
      // One that was asked again left its old card, whose other answers may have waited for it.
      yield* turn.withPermits(1)(flush(chat))
    })

    const replied = Effect.fnUntraced(function* (id: string, answer: Form.Answer) {
      const answered = cards.get(id)
      if (!answered) return yield* over((source) => source === id)
      cards.delete(id)
      for (const { part, row } of yield* questions.card(answered.chat, id)) {
        const value = answer[answered.fields[part]?.key]
        const words = value === undefined ? [] : Array.isArray(value) ? value : [String(value)]
        yield* questions.done([row.id], row.here && words.length > 0 ? { answer: words } : undefined)
      }
    })

    const cancelled = Effect.fnUntraced(function* (id: string, kept: boolean) {
      const dismissed = cards.get(id)
      if (!dismissed) return yield* over((source) => source === id)
      cards.delete(id)
      if (kept) return
      yield* questions.remove((yield* questions.card(dismissed.chat, id)).map(({ row }) => row.id))
    })

    /** The person wrote in the chat itself: what it asked before is over. A card it still waits on is not. */
    const spoke = Effect.fnUntraced(function* (sessionID: Session.ID) {
      const rows = (yield* questions.list({ sessionID })).filter((row) => !row.group || !cards.has(row.group))
      yield* questions.done(rows.filter((row) => row.state === "open").map((row) => row.id))
      yield* flush(sessionID)
    })

    yield* bus
      .subscribe([
        Form.Event.Created,
        Form.Event.Replied,
        Form.Event.Cancelled,
        Permission.Event.Asked,
        Permission.Event.Replied,
        SessionEvent.MetadataUpdated,
        SessionEvent.InboxEnqueued,
        SessionEvent.Execution.Succeeded,
        SessionEvent.Execution.Failed,
        SessionEvent.Execution.Interrupted,
        SessionEvent.Deleted,
        SessionEvent.Archived,
        SessionEvent.Unarchived,
      ])
      .pipe(
        Stream.runForEach((event) => {
          const handle = () => {
            switch (event.type) {
              case "form.created":
                return form(event.data.form, event.created)
              case "form.replied":
                return replied(event.data.id, event.data.answer)
              case "form.cancelled":
                return cancelled(event.data.id, event.data.kept === true)
              case "permission.asked":
                return waiting(
                  event.data.id,
                  event.data.sessionID,
                  event.data.message ?? event.data.action,
                  event.created,
                )
              case "permission.replied":
                return over((source) => source === event.data.requestID)
              case "session.metadata.updated":
                return card(event.data.sessionID, event.data.metadata)
              case "session.inbox.enqueued": {
                const { item } = event.data
                if (item.type !== "user") return Effect.void
                const metadata = item.payload.metadata
                // Neither a timer, nor another chat, nor an answer from the list is the person talking in this chat.
                if (metadata?.automation !== undefined || SessionLetter.sender(metadata)) return Effect.void
                if (metadata?.[QuestionLetter.answersKey] !== undefined) return Effect.void
                return turn.withPermits(1)(spoke(event.data.sessionID))
              }
              case "session.archived":
              case "session.unarchived":
                return changed
              case "session.deleted":
                return over((_, asker) => asker === event.data.sessionID).pipe(Effect.andThen(changed))
              default:
                // An interrupted request gets no reply: the end of the work ends it.
                return over((source, asker) => asker === event.data.sessionID && source.startsWith("per"))
            }
          }
          return Effect.suspend(handle).pipe(
            Effect.catchCause((cause) => Effect.logWarning("the list of questions missed something", cause)),
          )
        }),
        Effect.forkScoped({ startImmediately: true }),
      )

    /** Cards from before this list was there, and answers that were saved when the engine closed. */
    const start = Effect.gen(function* () {
      const chats = yield* db
        .select({ id: SessionTable.id, metadata: SessionTable.metadata })
        .from(SessionTable)
        .where(sql`json_extract(${SessionTable.metadata}, ${`$.${ForYou.metadataKey}.asks`}) = 1`)
        .all()
        .pipe(Effect.orDie)
      yield* Effect.forEach(chats, (chat) => card(chat.id, chat.metadata ?? undefined).pipe(Effect.ignore), {
        discard: true,
      })
      const saved = (yield* questions.list()).filter((row) => row.state === "saved")
      const groups = new Map(saved.map((row) => [row.group, row.sessionID]))
      yield* Effect.forEach(
        [...groups],
        ([source, sessionID]) => (source && sessionID ? turn.withPermits(1)(deliver(sessionID, source)) : Effect.void),
        { discard: true },
      )
    })
    yield* start.pipe(
      Effect.catchCause((cause) => Effect.logWarning("the list of questions could not catch up", cause)),
      Effect.forkScoped,
    )

    /** A question left the list: its card goes when nothing on it is left, else what is answered already goes on. */
    const takeDown = Effect.fnUntraced(function* (sessionID: Session.ID, source: string) {
      const shown = cards.get(source)
      if (shown && (yield* questions.card(sessionID, source)).length === 0) {
        const session = yield* sessions.get(shown.asker)
        return yield* Forms.Service.use((forms) => forms.cancel(Form.ID.make(source))).pipe(instances.provide(session))
      }
      const { metadata } = yield* sessions.get(sessionID)
      if (metadata && Option.getOrUndefined(cardOf(metadata[ForYou.metadataKey]))?.id === source) {
        const { [ForYou.metadataKey]: _, ...rest } = metadata
        yield* sessions.setMetadata({ sessionID, metadata: rest })
      }
      yield* deliver(sessionID, source)
    })

    const inItsChat = new RefusedError({ message: "This one is answered in its chat. Open the chat." })
    const live = (id: Question.ID) => [...elsewhere.values()].some((row) => row.id === id)

    return Service.of({
      list: Effect.fn("QuestionDesk.list")(function* (input) {
        const kept = yield* questions.list(input)
        const now = [...elsewhere.values()].map(({ asker: _, ...row }) => row)
        const rank = { open: 0, saved: 1, done: 2 }
        return [...now, ...kept].toSorted((a, b) => rank[a.state] - rank[b.state] || b.time.asked - a.time.asked)
      }),
      answer: Effect.fn("QuestionDesk.answer")((input) =>
        Effect.gen(function* () {
          if (live(input.id)) return yield* inItsChat
          const row = yield* questions.get(input.id)
          if (!row.here) return yield* inItsChat
          const answer = input.answer.map((words) => words.trim()).filter((words) => words !== "")
          if (answer.length === 0) return yield* new InvalidError({ message: "An answer needs words." })
          if (!row.multiple && answer.length > 1)
            return yield* new InvalidError({ message: "This question takes one answer." })
          if (!(yield* fits(row, answer)))
            return yield* new InvalidError({
              message: "The card in the chat does not take this answer. Open the chat.",
            })
          const saved = yield* questions.answer({ id: row.id, revision: input.revision, answer })
          if (!saved.sessionID) yield* questions.done([row.id])
          else if (row.state === "done")
            yield* send(saved.sessionID, [saved]).pipe(
              Effect.catchCause((cause) => Effect.logWarning("a changed answer could not reach its chat yet", cause)),
            )
          else if (saved.group) yield* deliver(saved.sessionID, saved.group)
          return yield* questions.get(row.id)
          // Somebody who closes the page right after answering has still answered.
        }).pipe(turn.withPermits(1), Effect.uninterruptible),
      ),
      remove: Effect.fn("QuestionDesk.remove")((id) =>
        Effect.gen(function* () {
          if (live(id)) return yield* inItsChat
          const row = yield* questions.get(id)
          const source = row.group
          if (!row.sessionID || !source) return yield* questions.remove([id])
          yield* questions.remove([id])
          yield* takeDown(row.sessionID, source).pipe(
            Effect.catchCause((cause) => Effect.logWarning("a question left the list and its card stayed up", cause)),
          )
        }).pipe(turn.withPermits(1), Effect.uninterruptible),
      ),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [QuestionList.node, Session.node, Instance.node, Bus.node, Database.node],
})
