// Watches a folder while this process has only two file handles left. Run in a process of its own, with a low limit.
import { closeSync, openSync } from "node:fs"
import { Effect, Logger } from "effect"
import { Watcher } from "@openrho/core/filesystem/watcher"

const held: number[] = []

/** Takes every file handle but two, which are fewer than a new watcher needs. */
const fill = () => {
  for (;;)
    try {
      held.push(openSync("/dev/null", "r"))
    } catch {
      break
    }
  held.splice(-2).forEach(closeSync)
}

await Effect.gen(function* () {
  const native = yield* Watcher.Native
  // What the first call loads is loaded before the handles run out.
  const watch = (target = process.argv[2]!) =>
    native.subscribe({ type: "directory", target, ignore: [], publish: () => {} })
  const first = yield* watch()
  yield* Effect.promise(async () => first?.unsubscribe())
  fill()
  const full = yield* watch()
  held.splice(0).forEach(closeSync)
  const again = yield* watch()
  // A folder that is watched holds the one watcher of this process, and another folder needs no new one.
  fill()
  const beside = yield* watch(process.argv[3])
  held.splice(0).forEach(closeSync)
  yield* Effect.promise(async () => again?.unsubscribe())
  yield* Effect.promise(async () => beside?.unsubscribe())
  console.log(JSON.stringify({ first: !!first, full: !!full, again: !!again, beside: !!beside }))
}).pipe(Effect.provide(Watcher.nativeLayer), Effect.provide(Logger.layer([])), Effect.runPromise)
process.exit(0)
