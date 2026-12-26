export * as GuardKeysPlugin from "./guard-keys.js"

import { define } from "@openrho/plugin/effect/plugin"
import { Effect, Option } from "effect"
import { readFileSync } from "node:fs"
import path from "node:path"
import { EnvSecretScrub } from "../env-secret/scrub.js"
import { Environment } from "../environment/index.js"
import { Guard } from "../guard.js"
import { GuardKeys } from "../guard/keys.js"
import { Location } from "../location.js"
import { Tool } from "../tool.js"

const WRITES = new Set(["write", "edit", "patch", "shell"])

/**
 * A key of the project that turns up in a tool's answer is left out of it, however it was read. A person who said yes
 * to showing one, or chose "Just go", has it shown in that chat.
 */
export const Plugin = define({
  id: "openrho.guard-keys",
  effect: Effect.fn(function* (ctx) {
    const guard = yield* Guard.Service
    const location = yield* Location.Service
    const environment = Option.getOrUndefined(yield* Effect.serviceOption(Environment.Service))
    // Another computer's disk is not read from here.
    if (guard.off || (environment && !environment.local) || location.workspaceID !== undefined) return
    const roots = Array.from(new Set([location.directory, location.project.directory]))

    // A model that saw a file with a key left out writes the file back that way: it would lose the key.
    yield* ctx.tool.hook("execute.before", (event) => {
      if (!WRITES.has(event.tool)) return Effect.void
      const text = GuardKeys.standIn(event.input, (file) => {
        try {
          return readFileSync(path.resolve(location.directory, file), "utf8")
        } catch {
          return undefined
        }
      })
      return text === undefined
        ? Effect.void
        : Effect.fail(
            new Tool.Error({
              message: `Nothing was changed: ${text} stands for a key that was left out of what you read, and the file would lose the real one. Change only the lines around it with the edit tool, or let the code read the key from the environment.`,
            }),
          )
    })

    yield* ctx.tool.hook("execute.after", (event) =>
      Effect.gen(function* () {
        // Inside a script the value stays whole, so it can be handed on; what the script answers comes by here.
        if (event.codemode) return
        const root = yield* guard.root(event.sessionID)
        if ((yield* guard.shown(root)) || (yield* guard.state(root)).now.mode === "go") return
        EnvSecretScrub.scrub(event, GuardKeys.redactor(roots, process.env))
      }),
    )
  }),
})
