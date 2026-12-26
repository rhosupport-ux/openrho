// Effect's router ends the path at the first `;` and reads escapes only before it: a broken escape after the `;` must not
// keep the guard from reading the ones in front. Run against the real router.
import { expect, test } from "bun:test"
import path from "node:path"
import { Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServerResponse } from "effect/http"
import { GuardJudge } from "../src/guard/judge"
import { GuardPlace } from "../src/guard/place"

const place = GuardPlace.make({
  folder: "/home/sam/shop",
  roots: ["/home/sam/shop"],
  home: "/home/sam",
  rules: path.posix,
  exists: () => true,
  own: [],
  scratch: "/tmp",
})
const look = {
  read: () => undefined,
  exists: () => undefined,
  count: () => undefined,
  branch: () => undefined,
  alias: () => undefined,
  own: () => false,
}
const says = (call: string) =>
  GuardJudge.judge({ action: "shell", resources: [`openrho api ${call}`], mode: "big", place, look }).map((x) => x.say)

/** The real router of the server, with two routes that answer their own name. */
const reaches = (method: string, route: string) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const router = yield* HttpRouter.HttpRouter
        yield* router.add("POST", "/api/experimental/rhobear/keys", HttpServerResponse.text("key made"))
        yield* router.add("PUT", "/api/guard", HttpServerResponse.text("guard changed"))
        const handle = HttpEffect.toWebHandler(router.asHttpEffect())
        const answer = yield* Effect.promise(() =>
          handle(new Request(new URL(route, "http://openrho.local").href, { method })),
        )
        return yield* Effect.promise(() => answer.text())
      }).pipe(Effect.provide(HttpRouter.layer as Layer.Layer<HttpRouter.HttpRouter>)),
    ),
  )

test("a key cannot be made without a question", async () => {
  const route = "/api/experimental/rhobear/%6beys;%"
  expect(await reaches("POST", route)).toBe("key made")
  expect(says(`post ${route}`)).toEqual(["account.key"])
})

test("the guard's own route is known with a `;` behind it, so fetch refuses it", async () => {
  expect(await reaches("PUT", "/api/guard;x")).toBe("guard changed")
  expect(GuardJudge.serverRoute("/api/guard;x")).toBe("/api/guard")
})
