export * as PushedNotes from "./pushed-notes.js"

import { define } from "@openrho/plugin/effect/plugin"
import { Pushed } from "@openrho/schema/pushed"
import { isRecord } from "@openrho/util/record"
import { Effect, Option, Schema } from "effect"
import path from "node:path"
import { KV } from "../kv.js"
import { Location } from "../location.js"
import { PushedBranches } from "../rho/pushed.js"
import { Session } from "../session.js"

/** Notes which branches a chat's agent pushed, for the card under its answer and the sign in the list of chats. */
const PREFIX = "openrho/pushed/"
const KEPT = 20
// What can push: git and gh by name, or a script that may call them. An `ls` is not followed by a look at git.
const PUSHES =
  /\bpush\b|\bpr\s+create\b|\b(?:release|publish|deploy|ship|sync)\b|\.(?:sh|bash|ps1|py|[cm]?[jt]s)\b|\b(?:make|just|npm|pnpm|yarn|bun)\b/i

const Items = Schema.Array(Pushed.Info)
const decode = Schema.decodeUnknownOption(Items)
const encode = Schema.encodeUnknownSync(Items)

export const read = Effect.fn("PushedNotes.read")(function* (kv: KV.Interface, sessionID: string) {
  return Option.getOrElse(decode(yield* kv.get(PREFIX + sessionID)), () => [])
})

export const all = Effect.fn("PushedNotes.all")(function* (kv: KV.Interface) {
  return (yield* KV.scanAll(kv, PREFIX)).flatMap((entry) => Option.getOrElse(decode(entry.value), () => []))
})

const same = (a: Pushed.Info, b: Pushed.Info) => a.repo === b.repo && a.branch === b.branch

/** Newest first. A branch pushed again keeps what is known of its pull request. */
export const keep = Effect.fn("PushedNotes.keep")(function* (kv: KV.Interface, items: readonly Pushed.Info[]) {
  for (const item of items) {
    const before = yield* read(kv, item.sessionID)
    const known = before.find((other) => same(other, item))
    const next = [
      { ...item, pull: item.pull ?? known?.pull ?? null, live: item.live },
      ...before.filter((other) => !same(other, item)),
    ]
      .toSorted((a, b) => b.at - a.at)
      .slice(0, KEPT)
    yield* kv.set(PREFIX + item.sessionID, encode(next) as Schema.Json)
  }
})

export const Plugin = define({
  id: "openrho.pushed-notes",
  effect: Effect.fn(function* (ctx) {
    const kv = yield* KV.Service
    const location = yield* Location.Service
    const sessions = yield* Session.Service
    // What a helper pushes belongs to the chat it works for.
    const chat = Effect.fnUntraced(function* (sessionID: Session.ID) {
      let id = sessionID
      for (let step = 0; step < 32; step++) {
        const parent = (yield* sessions.get(id).pipe(Effect.option)).pipe(Option.getOrUndefined)?.parentID
        if (!parent) break
        id = parent
      }
      return id
    })
    const started = new Map<string, number>()
    const command = (tool: string, input: unknown) =>
      tool === "shell" && isRecord(input) && typeof input.command === "string" && PUSHES.test(input.command)
        ? { text: input.command, folder: typeof input.workdir === "string" ? input.workdir : "" }
        : undefined

    yield* ctx.tool.hook("execute.before", (event) =>
      Effect.sync(() => {
        if (command(event.tool, event.input)) started.set(event.id, Date.now())
      }),
    )
    yield* ctx.tool.hook("execute.after", (event) =>
      Effect.gen(function* () {
        const from = started.get(event.id)
        started.delete(event.id)
        const ran = command(event.tool, event.input)
        if (from === undefined || !ran) return
        const found = yield* Effect.promise(() =>
          PushedBranches.since(
            PushedBranches.places(ran.text, path.resolve(location.directory, ran.folder)),
            from,
          ).catch(() => []),
        )
        if (found.length === 0) return
        const sessionID = yield* chat(event.sessionID)
        yield* keep(
          kv,
          found.map((item) => ({ ...item, sessionID, agent: event.agent })),
        )
      }),
    )
  }),
})
