import { makeGlobalNode } from "@opencode/util/effect/app-node"
import type { Server } from "node:http"
import { Clock, Context, Duration, Effect, Layer } from "effect"
import { ServerAuth } from "./auth"

export * as IdleExit from "./idle-exit"

/** What the service is doing now, read from memory: whether anything uses it, and a number that moves whenever use
 * starts or ends, so use that came and went between two looks is still seen. */
export interface Activity {
  readonly using: boolean
  readonly generation: number
}

/**
 * The background service serves every RHOBEAR program on the computer, so no one program's quit kills it. It ends
 * itself instead, after `after` with nothing using it (`activity`: a request or connection open, an event stream, a
 * session, shell command or automation run going) and nothing `scheduled` (an automation waiting on a timer or an
 * event, which needs the database). Once the program that started it has `released` it, it skips that wait, and
 * nothing else. It commits through `close`, which refuses new requests and then checks that nothing has changed since
 * the generation it last saw, so use that arrives during the slow check keeps it. A check that fails counts as in use:
 * a broken check must never end the service.
 */
export const watch = Effect.fnUntraced(function* (input: {
  readonly activity: Effect.Effect<Activity>
  readonly scheduled: Effect.Effect<boolean>
  readonly released: Effect.Effect<boolean>
  readonly close: (generation: number) => Effect.Effect<boolean>
  readonly shutdown: Effect.Effect<void>
  readonly after: Duration.Input
}) {
  const after = Duration.toMillis(input.after)
  // Activity and a release are read from memory every second; `scheduled`, which queries the database, at most every
  // minute.
  const every = Math.max(1, Math.min(after / 4, 1_000))
  const slow = Math.max(every, Math.min(after / 4, 60_000))
  // A failed read is use: its generation matches nothing, so it also starts the period again.
  const activity = input.activity.pipe(Effect.catchCause(() => Effect.succeed({ using: true, generation: Number.NaN })))
  let seen = Number.NaN
  let idleSince: number | undefined
  let checked = Number.NEGATIVE_INFINITY
  let wasReleased = false

  while (true) {
    yield* Effect.sleep(every)
    const now = yield* Clock.currentTimeMillis
    const current = yield* activity

    if (current.using || current.generation !== seen) {
      seen = current.generation
      idleSince = undefined
      continue
    }
    idleSince ??= now

    const released = yield* input.released.pipe(Effect.catchCause(() => Effect.succeed(false)))

    // A new release checks at once rather than waiting out the slow period.
    if (released && !wasReleased) checked = Number.NEGATIVE_INFINITY
    wasReleased = released

    if (now - checked < slow) continue
    checked = now

    if (yield* input.scheduled.pipe(Effect.catchCause(() => Effect.succeed(true)))) {
      idleSince = undefined
      continue
    }

    if (!released && now - idleSince < after) continue

    if (yield* input.close(seen).pipe(Effect.catchCause(() => Effect.succeed(false)))) return yield* input.shutdown
    // Something started while the slow check ran: look again from the start.
    idleSince = undefined
    checked = Number.NEGATIVE_INFINITY
  }
})

/**
 * What the service knows about who may end it and what it is serving. Only the program that started the service can
 * release it: it hands the service a key at start (OPENCODE_SERVICE_RELEASE_KEY), which no other client has, not even
 * one with the password or a paired device's token. Every request the server dispatches is held while it runs, a
 * socket (a terminal, a machine link, a browser tunnel) for as long as it is open; once a close commits, new ones are
 * refused.
 */
export class Release extends Context.Service<
  Release,
  {
    /** Asks the service to end once nothing uses it; whether it will: only a background service, and only with its key. */
    readonly request: (key: string) => Effect.Effect<boolean>
    readonly requested: Effect.Effect<boolean>
    /** Marks this server as one that `watch`es for a release, by the holder of `key`; without one, nobody can. */
    readonly watch: (key: string | undefined) => Effect.Effect<void>
    /** Counts `effect` as a request while it runs; once the service is closing, runs `closed` instead. */
    readonly hold: <A, E, R, B>(effect: Effect.Effect<A, E, R>, closed: Effect.Effect<B>) => Effect.Effect<A | B, E, R>
    /**
     * Counts use the router cannot see end, from now until the returned function is called (once is enough). Never
     * refused: what it counts was already let in, or is turned away by `hold`.
     */
    readonly track: Effect.Effect<() => void>
    /**
     * The requests running now (`open`), what `track` counts now (`tracked`), and a generation that moves as each
     * starts and ends.
     */
    readonly requests: Effect.Effect<{ readonly open: number; readonly tracked: number; readonly generation: number }>
    /**
     * Refuses new requests, then asks `still` whether nothing has changed; commits only if it says so and no request is
     * running, and otherwise lets requests in again.
     */
    readonly close: (still: Effect.Effect<boolean>) => Effect.Effect<boolean>
  }
>()("@opencode/server/IdleExit.Release") {}

export const releaseLayer = Layer.sync(Release, () => {
  let key: string | undefined
  let requested = false
  let open = 0
  let tracked = 0
  let generation = 0
  let closing = false

  return Release.of({
    request: (offered) =>
      Effect.sync(() => {
        if (!key || !ServerAuth.equalSecret(offered, key)) return false
        requested = true

        return true
      }),
    requested: Effect.sync(() => requested),
    watch: (starter) =>
      Effect.sync(() => {
        key = starter || undefined
      }),
    hold: <A, E, R, B>(effect: Effect.Effect<A, E, R>, closed: Effect.Effect<B>): Effect.Effect<A | B, E, R> =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          if (closing) return false
          open++
          generation++

          return true
        }),
        (entered): Effect.Effect<A | B, E, R> => (entered ? effect : closed),
        (entered) =>
          entered
            ? Effect.sync(() => {
                open--
                generation++
              })
            : Effect.void,
      ),
    track: Effect.sync(() => {
      tracked++
      generation++
      let ended = false

      return () => {
        if (ended) return
        ended = true
        tracked--
        generation++
      }
    }),
    requests: Effect.sync(() => ({ open, tracked, generation })),
    close: (still) =>
      Effect.gen(function* () {
        closing = true
        const ok = (yield* still.pipe(Effect.catchCause(() => Effect.succeed(false)))) && open === 0 && tracked === 0

        if (!ok) closing = false

        return ok
      }),
  })
})

/**
 * A response's body can still be on its way after the router has returned it (a file streamed to a slow reader), so
 * each one is use from its request until Node closes the response: finished, or its client gone.
 */
export const trackResponses = (server: Server, release: { readonly track: Effect.Effect<() => void> }) =>
  server.on("request", (_request, response) => {
    response.once("close", Effect.runSync(release.track))
  })

export const releaseNode = makeGlobalNode({ service: Release, layer: releaseLayer, deps: [] })
