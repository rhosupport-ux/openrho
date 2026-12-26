import { Option, Schema } from "effect"
import type { SessionInfo } from "@openrho/client/promise"
import type { AsyncStorage, SyncStorage } from "@solid-primitives/storage"
import type { Platform } from "@/runtime/platform/platform"
import { isSessionNotFoundError } from "@/runtime/server/errors"
import type { ServerCtx } from "@/runtime/server/runtime"

type Store = SyncStorage | AsyncStorage

type SessionModel = NonNullable<SessionInfo["model"]>

/** A chat that thinks less while a talk waits for it: the model it had, and the level the talk gave it. */
export type Lowered = { readonly model: SessionModel; readonly level: string }

const KEY = "openrho.talk.levels"

const Kept = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      model: Schema.Struct({
        providerID: Schema.String,
        id: Schema.String,
        variant: Schema.optional(Schema.String),
      }),
      level: Schema.String,
    }),
  ),
)

const decodeKept = Schema.decodeUnknownOption(Kept)

const nameOf = (server: string, sessionID: string) => `${server}\n${sessionID}`

/** One after the other: two chats that change at once must not write over each other's note. */
let last: Promise<unknown> = Promise.resolve()

/**
 * The desktop's own store: its main process has it on disk a moment later, and it outlives a window that closes. The
 * browser's `localStorage` waits seconds, which is longer than an answer takes.
 */
export const levelStore = (platform: Pick<Platform, "storage">): Store =>
  platform.storage?.("openrho.talk") ?? localStorage

async function read(store: Store): Promise<Record<string, Lowered>> {
  return { ...Option.getOrUndefined(decodeKept(await store.getItem(KEY))) }
}

/** Written down as it happens: the window may close in the middle of a talk, and nobody else knows the chat's own level. */
export function keepLevel(store: Store, server: string, sessionID: string, lowered: Lowered | undefined) {
  const write = async () => {
    const { [nameOf(server, sessionID)]: _, ...rest } = await read(store)
    const next = lowered ? { ...rest, [nameOf(server, sessionID)]: lowered } : rest

    if (Object.keys(next).length) await store.setItem(KEY, JSON.stringify(next))
    else await store.removeItem(KEY)
  }

  // No room to write it down: the end of the talk still puts the level back.
  const done = last.then(write).catch(() => {})
  last = done

  return done
}

/** The chat's own level comes back, unless the person chose another meanwhile. */
export async function giveBack(ctx: ServerCtx, sessionID: string, { model, level }: Lowered) {
  const now = (await ctx.sdk.api.session.get({ sessionID })).model

  if (now?.providerID === model.providerID && now.id === model.id && now.variant === level)
    await ctx.sdk.api.session.switchModel({ sessionID, model })
}

/** What a talk that was cut off left behind on this computer. */
export async function giveAllBack(store: Store, ctx: ServerCtx, server: string) {
  const kept = await read(store).catch(() => ({}))

  await Promise.all(
    Object.entries(kept).map(async ([name, lowered]) => {
      const [at, sessionID] = name.split(/\n(?=[^\n]*$)/)

      if (at !== server || !sessionID) return

      try {
        await giveBack(ctx, sessionID, lowered)
        await keepLevel(store, server, sessionID, undefined)
      } catch (cause) {
        // A chat that is gone needs nothing. One that cannot be reached now stays written down for the next time.
        if (isSessionNotFoundError(cause, sessionID)) await keepLevel(store, server, sessionID, undefined)
      }
    }),
  )
}
