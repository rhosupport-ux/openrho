export * as PullRequestNotes from "./pull-request-notes.js"

import { define } from "@openrho/plugin/effect/plugin"
import { Effect } from "effect"
import { KV } from "../kv.js"

/**
 * Notes which chat opened a pull request, so the Pull requests page can name it and lead back there. It reads the
 * address GitHub's `gh pr create` prints; one opened any other way simply has no chat.
 */
const PREFIX = "openrho/pull-request/"
const CREATES = /\bgh(?:\.exe)?\s+pr\s+create\b/
const ADDRESS = /https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+/g

export type Note = { readonly sessionID: string; readonly agent: string }

/** The pull request a finished shell command opened. `gh` prints its address last. */
export const opened = (input: unknown, result: { readonly output?: unknown; readonly content?: unknown }) => {
  if (!CREATES.test(JSON.stringify(input) ?? "")) return undefined
  return JSON.stringify([result.output, result.content]).match(ADDRESS)?.at(-1)
}

const parse = (value: KV.Value | undefined): Note | undefined => {
  if (!value || typeof value !== "object" || !("sessionID" in value) || !("agent" in value)) return undefined
  const { sessionID, agent } = value
  return typeof sessionID === "string" && typeof agent === "string" ? { sessionID, agent } : undefined
}

export const read = Effect.fn("PullRequestNotes.read")(function* (kv: KV.Interface, url: string) {
  return parse(yield* kv.get(PREFIX + url))
})

export const note = (kv: KV.Interface, url: string, value: Note) => kv.set(PREFIX + url, { ...value })

export const Plugin = define({
  id: "openrho.pull-request-notes",
  effect: Effect.fn(function* (ctx) {
    const kv = yield* KV.Service

    yield* ctx.tool.hook("execute.after", (event) =>
      Effect.gen(function* () {
        if (event.tool !== "shell" || event.status !== "completed") return
        const url = opened(event.input, event.result)
        if (url) yield* note(kv, url, { sessionID: event.sessionID, agent: event.agent })
      }),
    )
  }),
})
