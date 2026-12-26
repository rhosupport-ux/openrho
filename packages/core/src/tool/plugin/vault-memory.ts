export * as VaultMemoryTools from "./vault-memory.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import type { Tool } from "@openrho/schema/tool"
import { Effect, Schema } from "effect"
import { Location } from "../../location.js"
import { SessionMemory } from "../../rho/memory.js"

const limit = Schema.optionalKey(Schema.Int)
const query = Schema.String
const project = Schema.optionalKey(Schema.String)

export const Plugin = {
  id: "openrho.tool.vault-memory",
  effect: Effect.fn("VaultMemoryTools.Plugin")(function* (ctx: Context) {
    const memory = yield* SessionMemory.Service
    const location = yield* Location.Service
    const store = memory.store
    if (!store || location.workspaceID !== undefined) return
    const execute =
      <I, A>(search: (input: I, owner: string) => A) =>
      (input: I, context: Tool.Context) =>
        memory.owner(context.sessionID, context.agent).pipe(
          Effect.flatMap((owner) => SessionMemory.action(() => JSON.stringify(search(input, owner), null, 2))),
          Effect.map((output) => ({ output })),
          Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
        )
    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name: "vault_search",
          description:
            "Search past sessions, and the folders of notes and code the person added, using keywords. Cite each result's date and note. A newer matching note may revise an older one. Compare the passages before deciding.",
          options: { codemode: false },
          input: Schema.Struct({ query, limit, project, harness: Schema.optionalKey(Schema.String) }),
          output: Schema.String,
          execute: execute(store.search),
        })
        editor.add({
          name: "vault_find_sessions",
          description: "Find past sessions by topic or message keywords. Returns one dated card per session.",
          options: { codemode: false },
          input: Schema.Struct({ query, limit }),
          output: Schema.String,
          execute: execute(store.find),
        })
        editor.add({
          name: "vault_read_session",
          description:
            "Read a scrubbed session or file using its note reference or session ID. Continue with next_offset.",
          options: { codemode: false },
          input: Schema.Struct({ note: Schema.String, offset: limit, limit }),
          output: Schema.String,
          execute: execute(store.read),
        })
        editor.add({
          name: "vault_recent_handoffs",
          description:
            "List the newest dated session summaries and their sources. Narrow to a project, or read a full session with vault_read_session.",
          options: { codemode: false },
          input: Schema.Struct({ limit, project, status: Schema.optionalKey(Schema.String) }),
          output: Schema.String,
          execute: execute(store.handoffs),
        })
      })
      .pipe(Effect.orDie)
  }),
}
