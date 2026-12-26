import { Location } from "@openrho/core/location"
import { SessionMemory } from "@openrho/core/rho/memory"
import { FileNotFoundError, InvalidRequestError, ServiceUnavailableError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { join } from "node:path"
import { Api } from "../api"
import { response } from "../location"

export const MemoryHandler = HttpApiBuilder.group(Api, "server.memory", (handlers) =>
  Effect.gen(function* () {
    const memory = yield* SessionMemory.Service
    const unavailable = (error: SessionMemory.Unavailable) =>
      new ServiceUnavailableError({ message: error.message, service: "memory" })
    const use = <A>(run: (store: SessionMemory.Store) => A) => {
      const store = memory.store
      return store
        ? SessionMemory.action(() => run(store)).pipe(Effect.mapError(unavailable))
        : Effect.fail(unavailable(new SessionMemory.Unavailable()))
    }
    const folders = memory.folders.pipe(Effect.mapError(unavailable))
    const found = <A>(entry: A | undefined, note: string) =>
      entry
        ? Effect.succeed(entry)
        : Effect.fail(new FileNotFoundError({ path: note, message: "Memory does not have this." }))
    const status = use((store) => ({
      enabled: store.enabled(),
      folder: store.folder,
      rules: join(store.folder, "RULES.md"),
    }))
    return handlers
      .handle("memory.get", () => response(status))
      .handle("memory.update", (ctx) =>
        response(
          use((store) => store.setEnabled(ctx.payload.enabled)).pipe(
            Effect.andThen(memory.refresh),
            Effect.andThen(status),
          ),
        ),
      )
      .handle("memory.forget", () =>
        response(
          Effect.gen(function* () {
            const location = yield* Location.Service
            const key = SessionMemory.projectKey(location.project.id, location.directory)
            return { erased: yield* use((store) => store.forget(key)) }
          }),
        ),
      )
      .handle("memory.search", (ctx) =>
        response(
          use((store) => {
            const words = ctx.query.query?.trim()
            if (!words) return store.chats(ctx.query.limit).map((chat) => ({ ...chat, kind: "chat" as const }))
            return store.search({ query: words, limit: ctx.query.limit ?? 25 }).passages.map((passage) => ({
              note: passage.note,
              kind: passage.harness === "folder" ? ("file" as const) : ("chat" as const),
              title: passage.session_topic,
              project: passage.project,
              at: Date.parse(passage.recorded_at),
              excerpt: passage.excerpt,
            }))
          }),
        ),
      )
      .handle("memory.entry", (ctx) =>
        response(
          use((store) => store.entry(ctx.query.note)).pipe(
            Effect.flatMap((entry) => found(entry, ctx.query.note)),
          ),
        ),
      )
      .handle("memory.editEntry", (ctx) =>
        response(
          use((store) =>
            store.editNote(ctx.query.note, ctx.payload.text, ctx.payload.seen) ? store.entry(ctx.query.note) : undefined,
          ).pipe(Effect.flatMap((entry) => found(entry, ctx.query.note))),
        ),
      )
      .handle("memory.forgetEntry", (ctx) =>
        response(
          use((store) => ({
            erased: ctx.query.around === "true" ? store.forgetAround(ctx.query.note) : store.forgetNote(ctx.query.note),
          })),
        ),
      )
      .handle("memory.forgetEverything", () =>
        response(use((store) => store.forgetEverything()).pipe(Effect.andThen(status))),
      )
      .handle("memory.folders", () => response(memory.refresh.pipe(Effect.andThen(folders))))
      .handle("memory.addFolder", (ctx) =>
        response(
          Effect.gen(function* () {
            const result = yield* memory.addFolder(ctx.payload.path).pipe(Effect.mapError(unavailable))
            if (result === "added") return yield* folders
            return yield* new InvalidRequestError({
              kind: result,
              field: "path",
              message:
                result === "missing"
                  ? "This folder is not there."
                  : "Choose a folder inside this one. A whole disk or your whole home folder is too much.",
            })
          }),
        ),
      )
      .handle("memory.removeFolder", (ctx) =>
        response(memory.removeFolder(ctx.query.path).pipe(Effect.mapError(unavailable), Effect.andThen(folders))),
      )
  }),
)
