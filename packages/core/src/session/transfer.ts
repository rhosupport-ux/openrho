export * as SessionTransfer from "./transfer.js"

import { SessionTransfer } from "@openrho/schema/session-transfer"
import { Tool } from "@openrho/schema/tool"
import { Skill } from "@openrho/schema/skill"
import { and, asc, eq, inArray, ne } from "drizzle-orm"
import { Clock, Context, DateTime, Effect, Layer, Schema } from "effect"
import { map } from "effect/Array"
import path from "path"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { App } from "../app.js"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { DatabaseBatch } from "../database/batch.js"
import { Instance } from "../instance/service.js"
import { Location } from "../location.js"
import { Project } from "../project.js"
import { upsertProject } from "../project/sql.js"
import { AbsolutePath, RelativePath } from "../schema.js"
import { Session } from "../session.js"
import { Slug } from "../util/slug.js"
import { SessionBlob } from "./blob.js"
import { SessionEvent } from "./event.js"
import { SessionMessage } from "./message.js"
import { SessionProjector } from "./projector.js"
import type { SessionStore } from "./store.js"
import { SessionMessageTable, SessionTable } from "./sql.js"

export const Data = SessionTransfer.Data
export type Data = SessionTransfer.Data

export class ImportConflictError extends Schema.TaggedError<ImportConflictError>()(
  "SessionTransfer.ImportConflictError",
  { sessionID: Session.ID },
) {}

/** Some imported message IDs are already taken or repeat in the payload; the destination session row was never created. */
export class MessageConflictError extends Schema.TaggedError<MessageConflictError>()(
  "SessionTransfer.MessageConflictError",
  { sessionID: Session.ID },
) {}

/** The chat here is not the beginning of the one that comes back, so nothing was added. */
export class DivergedError extends Schema.TaggedError<DivergedError>()("SessionTransfer.DivergedError", {
  sessionID: Session.ID,
}) {
  override get message() {
    return "This chat was changed here since it left"
  }
}

export interface Interface {
  readonly export: (input: {
    sessionID: Session.ID
    sanitize?: boolean
  }) => Effect.Effect<Data, Session.NotFoundError | Session.MessageDecodeError>
  readonly import: (input: {
    data: Data
    location: Location.Ref
    /** Held from its first moment, for a chat that arrives before it may run here. */
    away?: SessionStore.Away
  }) => Effect.Effect<Session.Info, ImportConflictError | MessageConflictError | Session.NotFoundError>
  /**
   * Adds the messages `data` has after the ones already here, for a chat that went on elsewhere, and answers how many
   * that were. Its messages must begin with every finished message here, in the same order; with `replace`, those here
   * are undone from the first one that is another there. An answer that broke off here stays where it is. Where the
   * chat works, what it may do and its metadata stay as they are here; its name and what it spent come along.
   */
  readonly append: (input: {
    data: Data
    replace?: boolean
  }) => Effect.Effect<number, DivergedError | MessageConflictError | Session.NotFoundError>
  /** Whether `append` with `replace` could take these in: no message twice, and none that another chat here has. */
  readonly fits: (data: Data) => Effect.Effect<void, MessageConflictError>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SessionTransfer") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const app = yield* App.Service
    const bus = yield* Bus.Service
    const { db } = yield* Database.Service
    const instances = yield* Instance.Service
    const projects = yield* Project.Service
    const sessions = yield* Session.Service
    const encodeMessage = Schema.encodeSync(SessionMessage.Info)

    /** Messages as rows, with the media they carry taken out beside them. */
    const prepare = (messages: readonly SessionMessage.Info[]) =>
      messages.map((message) => {
        const { id: _, type, ...data } = encodeMessage(message)
        return {
          id: message.id,
          type,
          time_created: DateTime.toEpochMillis(message.time.created),
          data,
          split: SessionBlob.split(data),
        }
      })

    /** Stores the rows in order after `seq`, inside the commit of the event that brings them. */
    const store = Effect.fnUntraced(function* (
      sessionID: Session.ID,
      rows: ReturnType<typeof prepare>,
      seq: number,
      media: boolean,
    ) {
      if (rows.length === 0) return
      if (media) yield* Effect.forEach(rows, (row) => SessionBlob.save(db, row.split.blobs), { discard: true })
      const stored = rows.map(({ split, data, ...row }, index) => ({
        ...row,
        session_id: sessionID,
        seq: seq + index + 1,
        data: media ? split.data : data,
      }))
      for (const batch of DatabaseBatch.insertBatches(SessionMessageTable, stored))
        yield* db.insert(SessionMessageTable).values(batch).run().pipe(Effect.orDie)
      if (media)
        yield* Effect.forEach(
          stored,
          (message, index) =>
            SessionBlob.recordHashes(
              db,
              { sessionID, messageID: message.id, seq: message.seq },
              new Set(rows[index]!.split.blobs.map((blob) => blob.hash)),
            ),
          { discard: true },
        )
      yield* Bus.reserveSequence(db, sessionID, seq + stored.length)
    })

    /** Whether any of these message IDs is already used here, by another chat than this one if one is named. */
    const taken = Effect.fnUntraced(function* (ids: SessionMessage.ID[], but?: Session.ID) {
      for (const batch of batches(ids)) {
        const row = yield* db
          .select({ id: SessionMessageTable.id })
          .from(SessionMessageTable)
          .where(and(inArray(SessionMessageTable.id, batch), but ? ne(SessionMessageTable.session_id, but) : undefined))
          .get()
          .pipe(Effect.orDie)
        if (row) return true
      }
      return false
    })

    const fits = Effect.fn("SessionTransfer.fits")(function* (data: Data) {
      const ids = data.messages.filter(isSettled).map((message) => message.id)
      if (new Set(ids).size !== ids.length || (yield* taken(ids, data.info.id)))
        return yield* new MessageConflictError({ sessionID: data.info.id })
    })

    return Service.of({
      fits,
      export: Effect.fn("SessionTransfer.export")(function* (input) {
        const data = {
          info: yield* sessions.get(input.sessionID),
          messages: (yield* sessions.messages({ sessionID: input.sessionID, order: "asc" })).filter(isSettled),
        }
        return input.sanitize ? sanitize(data) : data
      }),
      import: Effect.fn("SessionTransfer.import")(function* (input) {
        const sessionID = input.data.info.id
        const recorded = yield* db
          .select({ id: SessionTable.id })
          .from(SessionTable)
          .where(eq(SessionTable.id, sessionID))
          .get()
          .pipe(Effect.orDie)
        if (recorded) return yield* new ImportConflictError({ sessionID })
        const settled = input.data.messages.filter(isSettled)
        const messageIDs = settled.map((message) => message.id)
        if (new Set(messageIDs).size !== messageIDs.length) return yield* new MessageConflictError({ sessionID })
        if (yield* taken(messageIDs)) return yield* new MessageConflictError({ sessionID })
        if (input.data.info.parentID) yield* sessions.get(input.data.info.parentID)
        const project = yield* projects.resolve(input.location.directory)
        yield* upsertProject(db, project).pipe(Effect.orDie)
        const importedAt = yield* Clock.currentTimeMillis
        const subpath = RelativePath.make(
          path.relative(project.directory, input.location.directory).replaceAll("\\", "/"),
        )
        // Only inline media the import carries becomes blobs, and only its blobs get refs: refs it carried in
        // could otherwise keep or expose blobs it never held. The destination's config is loaded only when needed.
        const incoming = prepare(settled)
        const media =
          incoming.some((row) => row.split.moved) &&
          (yield* SessionBlob.enabledFor(instances, {
            ...input.data.info,
            projectID: project.id,
            location: input.location,
            subpath,
          }))
        yield* bus
          .publish(
            SessionEvent.Created,
            {
              sessionID,
              parentID: input.data.info.parentID,
              slug: Slug.create(),
              version: app.version,
              projectID: project.id,
              location: input.location,
              subpath,
              title: input.data.info.title,
              agent: input.data.info.agent,
              model: input.data.info.model,
              metadata: input.data.info.metadata,
              permissions: input.data.info.permissions,
              history: settled.length > 0 || undefined,
            },
            {
              location: input.location,
              commit: (seq) =>
                Effect.gen(function* () {
                  yield* store(sessionID, incoming, seq, media)
                  yield* db
                    .update(SessionTable)
                    .set({
                      away: input.away,
                      cost: input.data.info.cost,
                      tokens_input: input.data.info.tokens.input,
                      tokens_output: input.data.info.tokens.output,
                      tokens_reasoning: input.data.info.tokens.reasoning,
                      tokens_cache_read: input.data.info.tokens.cache.read,
                      tokens_cache_write: input.data.info.tokens.cache.write,
                      time_created: DateTime.toEpochMillis(input.data.info.time.created),
                      time_updated: importedAt,
                      time_busy:
                        input.data.info.time.idle && input.data.info.time.busy
                          ? Math.min(
                              DateTime.toEpochMillis(input.data.info.time.idle),
                              DateTime.toEpochMillis(input.data.info.time.busy),
                            )
                          : null,
                      time_idle: input.data.info.time.idle ? DateTime.toEpochMillis(input.data.info.time.idle) : null,
                      time_viewed:
                        input.data.info.time.idle && input.data.info.time.viewed
                          ? Math.min(
                              DateTime.toEpochMillis(input.data.info.time.idle),
                              DateTime.toEpochMillis(input.data.info.time.viewed),
                            )
                          : null,
                      idle_outcome: input.data.info.time.idle ? (input.data.info.outcome ?? null) : null,
                      time_archived: input.data.info.time.archived
                        ? DateTime.toEpochMillis(input.data.info.time.archived)
                        : null,
                    })
                    .where(eq(SessionTable.id, sessionID))
                    .run()
                    .pipe(Effect.orDie)
                }),
            },
          )
          .pipe(
            Effect.catchDefect((defect) =>
              defect instanceof SessionProjector.SessionAlreadyProjected
                ? Effect.fail(new ImportConflictError({ sessionID }))
                : Effect.die(defect),
            ),
          )
        return yield* sessions.get(sessionID).pipe(Effect.orDie)
      }),
      append: Effect.fn("SessionTransfer.append")(function* (input) {
        const sessionID = input.data.info.id
        const here = yield* sessions.get(sessionID)
        const settled = input.data.messages.filter(isSettled)
        const ids = settled.map((message) => message.id)
        yield* fits(input.data)
        const finished = sessions.messages({ sessionID, order: "asc" }).pipe(
          Effect.map((messages) => messages.filter(isSettled).map((message) => message.id)),
          Effect.orDie,
        )
        const before = yield* finished
        const parted = before.findIndex((id, index) => id !== ids[index])
        if (parted >= 0) {
          if (!input.replace) return yield* new DivergedError({ sessionID })
          // As if the person had undone it here: everything that follows from a message goes with it.
          yield* bus.publish(
            SessionEvent.RevertEvent.Committed,
            { sessionID, to: before[parted]! },
            { location: here.location },
          )
        }
        const count = parted >= 0 ? parted : before.length
        const incoming = prepare(settled.slice(count))
        if (incoming.length === 0) return 0
        // Read again inside the commit, so a message that arrives meanwhile cannot end up in the middle.
        const rows = db
          .select({ id: SessionMessageTable.id })
          .from(SessionMessageTable)
          .where(eq(SessionMessageTable.session_id, sessionID))
          .orderBy(asc(SessionMessageTable.seq))
          .all()
          .pipe(
            Effect.orDie,
            Effect.map((found) => found.map((row) => row.id).join()),
          )
        const now = yield* rows
        const media = incoming.some((row) => row.split.moved) && (yield* SessionBlob.enabledFor(instances, here))
        const { cost, tokens, title } = input.data.info
        yield* bus.publish(
          SessionEvent.MetadataUpdated,
          { sessionID, metadata: here.metadata ?? {}, history: true },
          {
            location: here.location,
            commit: (seq) =>
              Effect.gen(function* () {
                if ((yield* rows) !== now) return yield* new DivergedError({ sessionID })
                yield* store(sessionID, incoming, seq, media)
                yield* db
                  .update(SessionTable)
                  .set({
                    cost,
                    tokens_input: tokens.input,
                    tokens_output: tokens.output,
                    tokens_reasoning: tokens.reasoning,
                    tokens_cache_read: tokens.cache.read,
                    tokens_cache_write: tokens.cache.write,
                  })
                  .where(eq(SessionTable.id, sessionID))
                  .run()
                  .pipe(Effect.orDie)
              }),
          },
        )
        if (title !== undefined && title !== here.title)
          yield* bus.publish(SessionEvent.Renamed, { sessionID, title }, { location: here.location })
        return incoming.length
      }),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [App.node, Bus.node, Database.node, Instance.node, Project.node, Session.node],
})

function isSettled(message: SessionMessage.Info) {
  if (message.type === "assistant") return message.time.completed !== undefined
  if (message.type === "shell" || message.type === "compaction") return message.status !== "running"
  return true
}

function batches<T>(items: T[]) {
  return Array.from({ length: Math.ceil(items.length / 500) }, (_, index) =>
    items.slice(index * 500, (index + 1) * 500),
  )
}

function redact(kind: string, id: string, value: string) {
  return value.trim() ? `[redacted:${kind}:${id}]` : value
}

function metadata(kind: string, id: string, value: Readonly<Record<string, unknown>> | undefined) {
  if (!value) return value
  return Object.keys(value).length > 0 ? { redacted: `${kind}:${id}` } : value
}

function sanitize(data: Data): Data {
  return {
    info: {
      ...data.info,
      title: data.info.title === undefined ? undefined : redact("session-title", data.info.id, data.info.title),
      metadata:
        data.info.metadata && Object.keys(data.info.metadata).length > 0
          ? { redacted: `session-metadata:${data.info.id}` }
          : data.info.metadata,
      location: {
        ...data.info.location,
        directory: AbsolutePath.make(`/${redact("session-directory", data.info.id, data.info.location.directory)}`),
      },
      revert: data.info.revert
        ? {
            ...data.info.revert,
            files: data.info.revert.files?.map((file, index) => ({
              ...file,
              file: redact("revert-file", String(index), file.file),
              patch: redact("revert-patch", String(index), file.patch),
            })),
          }
        : undefined,
    },
    messages: data.messages.map(sanitizeMessage),
  }
}

function sanitizeMessage(message: SessionMessage.Info): SessionMessage.Info {
  const meta = metadata("message-metadata", message.id, message.metadata)
  if (message.type === "user")
    return {
      ...message,
      metadata: meta,
      text: redact("text", message.id, message.text),
      files: message.files?.map((file, index) => ({
        ...file,
        data: "",
        source: { type: "inline" },
        name: file.name === undefined ? undefined : redact("file-name", String(index), file.name),
        description:
          file.description === undefined ? undefined : redact("file-description", String(index), file.description),
        mention: file.mention
          ? { ...file.mention, text: redact("file-mention", String(index), file.mention.text) }
          : undefined,
      })),
      agents: message.agents?.map((agent, index) => ({
        ...agent,
        name: redact("agent-name", String(index), agent.name),
        mention: agent.mention
          ? { ...agent.mention, text: redact("agent-mention", String(index), agent.mention.text) }
          : undefined,
      })),
      skills: message.skills?.map((skill, index) => ({
        ...skill,
        name: Skill.Name.make(redact("skill-name", String(index), skill.name)),
        text: skill.text === undefined ? undefined : redact("skill", String(index), skill.text),
        mention: skill.mention
          ? { ...skill.mention, text: redact("skill-mention", String(index), skill.mention.text) }
          : undefined,
      })),
    }
  if (message.type === "synthetic")
    return {
      ...message,
      metadata: meta,
      text: redact("synthetic", message.id, message.text),
      description:
        message.description === undefined
          ? undefined
          : redact("synthetic-description", message.id, message.description),
    }
  if (message.type === "system") return { ...message, metadata: meta, text: redact("system", message.id, message.text) }
  if (message.type === "skill") return { ...message, metadata: meta, text: redact("skill", message.id, message.text) }
  if (message.type === "shell")
    return {
      ...message,
      metadata: meta,
      command: redact("shell-command", message.id, message.command),
      output: message.output
        ? { ...message.output, output: redact("shell-output", message.id, message.output.output) }
        : undefined,
    }
  if (message.type === "assistant")
    return {
      ...message,
      metadata: meta,
      content: message.content.map((content) => {
        if (content.type === "text")
          return {
            ...content,
            text: redact("text", message.id, content.text),
            native: content.native ? { redacted: `text-native:${message.id}` } : undefined,
          }
        if (content.type === "reasoning")
          return {
            ...content,
            text: redact("reasoning", message.id, content.text),
            native: content.native ? { redacted: `reasoning-native:${message.id}` } : undefined,
          }
        return {
          ...content,
          native: content.native ? { redacted: `tool-native:${message.id}` } : undefined,
          state: sanitizeToolState(message.id, content.state),
        }
      }),
    }
  if (message.type === "compaction") {
    if (message.status === "failed")
      return {
        ...message,
        metadata: meta,
      }
    return {
      ...message,
      metadata: meta,
      summary: redact("compaction-summary", message.id, message.summary),
      ...(message.status === "completed" ? { native: metadata("compaction-native", message.id, message.native) } : {}),
    }
  }
  return { ...message, metadata: meta }
}

function sanitizeToolState(id: string, state: SessionMessage.ToolState): SessionMessage.ToolState {
  if (state.status === "streaming") return { ...state, input: redact("tool-input", id, state.input) }
  if (state.status === "running")
    return { ...state, input: { redacted: `tool-input:${id}` }, metadata: { redacted: `tool-metadata:${id}` } }
  const meta = state.metadata === undefined ? undefined : { redacted: `tool-metadata:${id}` }
  if (state.status === "completed")
    return {
      ...state,
      input: { redacted: `tool-input:${id}` },
      content: map(state.content, (item) => sanitizeToolContent(id, item)),
      metadata: meta,
    }
  return {
    ...state,
    input: { redacted: `tool-input:${id}` },
    content: state.content ? map(state.content, (item) => sanitizeToolContent(id, item)) : undefined,
    metadata: meta,
  }
}

function sanitizeToolContent(id: string, content: Tool.Content): Tool.Content {
  if (content.type === "text") return { ...content, text: redact("tool-output", id, content.text) }
  return {
    ...content,
    uri: redact("tool-file-uri", id, content.uri),
    name: content.name === undefined ? undefined : redact("tool-file-name", id, content.name),
  }
}
