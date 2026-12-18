import { expect } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { it } from "../../core/test/lib/effect"
import { createServer, get, type ServerResponse } from "node:http"
import { IdleExit } from "../src/idle-exit"

// The background service serves every RHOBEAR program on the computer, so no one program's quit ends it. It ends
// itself once nothing has used it for the whole idle period: no request or connection open, no event stream, no
// session, shell command or automation run going, nothing scheduled.

/** A service whose activity the test sets; `close` commits only when nothing changed since the watcher looked. */
const service = (initial: { using?: boolean; scheduled?: boolean; released?: boolean } = {}) =>
  Effect.gen(function* () {
    const state = { using: false, generation: 0, scheduled: false, released: false, ...initial }
    const stopped = yield* Deferred.make<void>()
    const use = (using: boolean) => {
      state.using = using
      state.generation++
    }

    return {
      state,
      use,
      // Something that starts and ends between two of the watcher's looks.
      pulse: () => {
        use(true)
        use(false)
      },
      stopped,
      input: {
        activity: Effect.sync(() => ({ using: state.using, generation: state.generation })),
        scheduled: Effect.sync(() => state.scheduled),
        released: Effect.sync(() => state.released),
        close: (generation: number) => Effect.sync(() => !state.using && generation === state.generation),
        shutdown: Deferred.succeed(stopped, undefined).pipe(Effect.asVoid),
        after: "15 minutes" as const,
      },
    }
  })

it.effect("shuts the service down once it has been idle for the whole period, and not before", () =>
  Effect.gen(function* () {
    const s = yield* service({ using: true })
    yield* IdleExit.watch(s.input).pipe(Effect.forkScoped)

    yield* TestClock.adjust("1 hour")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    s.use(false)
    yield* TestClock.adjust("10 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    // Use in between starts the period again.
    s.use(true)
    yield* TestClock.adjust("1 minute")
    s.use(false)
    yield* TestClock.adjust("10 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    yield* TestClock.adjust("6 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(true)
  }),
)

// A request or a run that starts and ends between two looks still counts as use.
it.effect("use that starts and ends between two looks starts the period again", () =>
  Effect.gen(function* () {
    const s = yield* service()
    yield* IdleExit.watch(s.input).pipe(Effect.forkScoped)

    yield* TestClock.adjust("14 minutes")
    s.pulse()
    yield* TestClock.adjust("14 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    yield* TestClock.adjust("2 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(true)
  }),
)

it.effect("an automation scheduled keeps the service, however long nothing else uses it", () =>
  Effect.gen(function* () {
    const s = yield* service({ scheduled: true })
    yield* IdleExit.watch(s.input).pipe(Effect.forkScoped)

    yield* TestClock.adjust("2 hours")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    s.state.scheduled = false
    yield* TestClock.adjust("17 minutes")
    expect(yield* Deferred.isDone(s.stopped)).toBe(true)
  }),
)

it.effect("a check that fails counts as in use, so a broken check never ends the service", () =>
  Effect.gen(function* () {
    for (const broken of ["activity", "scheduled"] as const) {
      const s = yield* service({ released: true })
      const fiber = yield* IdleExit.watch({
        ...s.input,
        [broken]: Effect.die(new Error("the database is locked")),
      }).pipe(Effect.forkScoped)

      yield* TestClock.adjust("2 hours")
      expect(yield* Deferred.isDone(s.stopped)).toBe(false)
      yield* Fiber.interrupt(fiber)
    }
  }),
)

// The program that started the service releases it when it quits. A release waives the idle period, never the rest:
// a client still attached, work still running or an automation scheduled keeps the service.
it.effect("a released service ends once nothing uses it and nothing is scheduled, not before", () =>
  Effect.gen(function* () {
    const s = yield* service({ using: true, scheduled: true, released: true })
    yield* IdleExit.watch(s.input).pipe(Effect.forkScoped)

    yield* TestClock.adjust("1 hour")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    // The last client left and the last run ended, but an automation is still scheduled.
    s.use(false)
    yield* TestClock.adjust("1 hour")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    s.state.scheduled = false
    yield* TestClock.adjust("1 minute")
    expect(yield* Deferred.isDone(s.stopped)).toBe(true)
  }),
)

// The slow check (the database) must not let a client or run that arrived while it ran slip
// through. The watcher commits only through `close`, with what it saw before that check.
it.effect("a client that attaches while the slow check runs keeps the service", () =>
  Effect.gen(function* () {
    const s = yield* service({ released: true })
    const asked = yield* Deferred.make<void>()
    const answer = yield* Deferred.make<boolean>()
    yield* IdleExit.watch({
      ...s.input,
      scheduled: Deferred.succeed(asked, undefined).pipe(Effect.andThen(Deferred.await(answer))),
    }).pipe(Effect.forkScoped)

    yield* TestClock.adjust("2 seconds")
    yield* Deferred.await(asked)
    s.use(true)
    yield* Deferred.succeed(answer, false)
    yield* TestClock.adjust("1 second")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)
  }),
)

it.effect("use that starts and ends while the slow check runs keeps the service", () =>
  Effect.gen(function* () {
    const s = yield* service({ released: true })
    const asked = yield* Deferred.make<void>()
    const answer = yield* Deferred.make<boolean>()
    let first = true
    yield* IdleExit.watch({
      ...s.input,
      scheduled: Effect.suspend(() => {
        if (!first) return Effect.succeed(false)
        first = false

        return Deferred.succeed(asked, undefined).pipe(Effect.andThen(Deferred.await(answer)))
      }),
    }).pipe(Effect.forkScoped)

    yield* TestClock.adjust("2 seconds")
    yield* Deferred.await(asked)
    s.pulse()
    yield* Deferred.succeed(answer, false)
    yield* TestClock.adjust("500 millis")
    expect(yield* Deferred.isDone(s.stopped)).toBe(false)

    // With nothing more, the released service ends at the next look.
    yield* TestClock.adjust("2 seconds")
    expect(yield* Deferred.isDone(s.stopped)).toBe(true)
  }),
)

// Only the program that started the service can release it: it hands the service a key when it starts it, which no
// other client (another program, a paired device) has. A service started without one can't be released.
it.effect("a release needs the key the service was started with", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    expect(yield* release.request("starter-key")).toBe(false)

    yield* release.watch("starter-key")
    expect(yield* release.request("another-key")).toBe(false)
    expect(yield* release.request("")).toBe(false)
    expect(yield* release.requested).toBe(false)
    expect(yield* release.request("starter-key")).toBe(true)
    expect(yield* release.requested).toBe(true)
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)

it.effect("a service started without a key can't be released", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    yield* release.watch(undefined)
    expect(yield* release.request("")).toBe(false)
    expect(yield* release.requested).toBe(false)
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)

// Every request the server dispatches is held while it runs: a plain request, and a socket (a terminal, a machine
// link, a browser tunnel) for as long as it is open. Each start and end moves the generation.
it.effect("a request is counted while it runs, and moves the generation as it starts and ends", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    const open = yield* Deferred.make<void>()
    const done = yield* Deferred.make<void>()
    const before = yield* release.requests
    expect(before.open).toBe(0)

    const fiber = yield* release
      .hold(
        Deferred.succeed(open, undefined).pipe(Effect.andThen(Deferred.await(done)), Effect.as("served")),
        Effect.succeed("refused"),
      )
      .pipe(Effect.forkScoped)
    yield* Deferred.await(open)
    const during = yield* release.requests
    expect(during.open).toBe(1)
    expect(during.generation).not.toBe(before.generation)

    yield* Deferred.succeed(done, undefined)
    expect(yield* Fiber.join(fiber)).toBe("served")
    const after = yield* release.requests
    expect(after.open).toBe(0)
    expect(after.generation).not.toBe(during.generation)
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)

// Shutting down refuses new requests first and then looks again, so nothing is let in between the last look and the end.
it.effect("closing refuses new requests; a close the last look turns down lets them in again", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    const serve = release.hold(Effect.succeed("served"), Effect.succeed("refused"))

    expect(yield* release.close(Effect.succeed(false))).toBe(false)
    expect(yield* serve).toBe("served")

    // What the last look sees: a request let in while it runs is refused.
    let during: string | undefined
    expect(
      yield* release.close(
        serve.pipe(
          Effect.map((result) => {
            during = result

            return true
          }),
        ),
      ),
    ).toBe(true)
    expect(during).toBe("refused")
    expect(yield* serve).toBe("refused")
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)

it.effect("a close never commits while a request is still running", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    const open = yield* Deferred.make<void>()
    const done = yield* Deferred.make<void>()
    yield* release
      .hold(Deferred.succeed(open, undefined).pipe(Effect.andThen(Deferred.await(done))), Effect.void)
      .pipe(Effect.forkScoped)
    yield* Deferred.await(open)

    expect(yield* release.close(Effect.succeed(true))).toBe(false)
    expect(yield* release.hold(Effect.succeed("served"), Effect.succeed("refused"))).toBe("served")
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)

// A response's body can still be on its way after the router returns it (a file streamed to a slow reader), so each
// response is counted from its request until Node closes it: finished, or the client gone.
it.live("a response is use until its body has finished or its client is gone, not when its handler returns", () =>
  Effect.gen(function* () {
    const release = yield* IdleExit.Release
    const responses: ServerResponse[] = []
    const server = createServer((_request, response) => {
      response.writeHead(200)
      response.write("first part")
      responses.push(response)
    })
    IdleExit.trackResponses(server, release)
    yield* Effect.acquireRelease(
      Effect.promise(() => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))),
      () => Effect.sync(() => (server.closeAllConnections(), server.close())),
    )
    const port = (server.address() as { port: number }).port
    const open = () =>
      new Promise<{ ended: Promise<void>; abort: () => void }>((resolve) => {
        const request = get({ host: "127.0.0.1", port }, (response) => {
          const ended = new Promise<void>((done) => response.on("end", done).on("close", done))
          response.once("data", () => resolve({ ended, abort: () => request.destroy() }))
        })
        request.on("error", () => {})
      })
    const until = (open: number) =>
      Effect.promise(async () => {
        while ((await Effect.runPromise(release.requests)).tracked !== open) await new Promise((r) => setTimeout(r, 5))
      })

    // The handler has returned and the first part has arrived, the rest has not: still in use, and no close commits.
    const finishing = yield* Effect.promise(open)
    yield* until(1)
    expect(yield* release.close(Effect.succeed(true))).toBe(false)
    responses[0]!.end("last part")
    yield* Effect.promise(() => finishing.ended)
    yield* until(0)

    // A client that goes away mid-body ends the use too.
    const leaving = yield* Effect.promise(open)
    yield* until(1)
    leaving.abort()
    yield* until(0)
    expect(yield* release.close(Effect.succeed(true))).toBe(true)
  }).pipe(Effect.provide(IdleExit.releaseLayer)),
)
