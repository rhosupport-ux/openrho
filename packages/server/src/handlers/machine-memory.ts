import { PersistentPty } from "@openrho/core/persistent-pty"
import { MemoryShort } from "@openrho/core/memory-short"
import { MachineMemory } from "@openrho/core/rho/machine-memory"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { ForbiddenError } from "@openrho/protocol/errors"
import { Effect, Option, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"

export const MachineMemoryHandler = HttpApiBuilder.group(Api, "server.machineMemory", (handlers) =>
  Effect.gen(function* () {
    const execution = yield* SessionExecution.Service
    const terminals = yield* PersistentPty.Service
    const sessions = yield* Session.Service
    const short = yield* MemoryShort.Service

    // A program says which chat it belongs to, and it may be a chat of another engine on this computer.
    const ours = Effect.fnUntraced(function* (chat: MachineMemory.Snapshot["chats"][number]) {
      const id = Schema.decodeUnknownOption(Session.ID)(chat.id)
      if (Option.isNone(id)) return []
      const session = yield* sessions.get(id.value).pipe(Effect.option)
      return Option.isSome(session) ? [{ ...chat, title: session.value.title }] : []
    })

    return handlers.handle("machineMemory.get", () =>
      Effect.gen(function* () {
        // A phone paired with this computer may not learn the programs and paths it runs.
        if (yield* PairedDevices.Current)
          return yield* new ForbiddenError({ message: "Only the computer itself can read its memory" })

        const working = yield* execution.active
        // No daemon means no terminals to follow, and each chat then holds only what it carries in its environment.
        const ptys = yield* terminals
          .list()
          .pipe(Effect.catchTag("PersistentPty.UnavailableError", () => Effect.succeed([])))
        const roots = new Map(ptys.flatMap((pty) => (pty.pid > 0 ? [[pty.pid, pty.sessionID] as const] : [])))

        const snapshot = yield* Effect.promise(() => MachineMemory.state({ working, terminals: roots }))
        const chats = yield* Effect.forEach(snapshot.chats, ours)
        const letGo = yield* short.last
        return { ...snapshot, chats: chats.flat(), ...(letGo ? { letGo } : {}) }
      }),
    )
  }),
)
