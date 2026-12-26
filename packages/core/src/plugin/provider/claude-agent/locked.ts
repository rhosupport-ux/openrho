export * as ClaudeLocked from "./locked.js"

/**
 * Chats on a person's Claude plan wait for Anthropic's approval: its terms let no other maker offer a claude.ai login
 * or a plan's limits without it. Until then nothing here starts `claude` or uses a plan. The provider stands in its
 * place and says so, and a chat begun on it can still be read and go on with another model. A Claude API key is the
 * ordinary Anthropic provider and is not affected.
 */
import type { Context } from "@openrho/plugin/effect/plugin"
import { Effect } from "effect"
import { ClaudeAgentLanguageModel } from "./language-model/claude-agent-language-model.js"
import { ClaudeProvider } from "./provider.js"

/** False once Anthropic has said yes. */
export const LOCKED = true

export const WAITING = "Use your Claude plan: waiting for Anthropic's OK"
export const ANSWER =
  "Chats on a Claude plan are waiting for Anthropic's OK. Your chat is kept: pick another model to go on, or add a Claude API key."

export const register = Effect.fn("ClaudeLocked.register")(function* (ctx: Context) {
  yield* ClaudeProvider.registerSaved(ctx)

  yield* ctx.integration.transform((editor) => {
    editor.update(ClaudeProvider.ID, (integration) => {
      integration.name = "Claude Agent"
      integration.metadata = { locked: WAITING }
    })
  })

  const connection = yield* ctx.integration.connection.active(ClaudeProvider.ID)
  if (connection)
    yield* ctx.integration.connection.status({
      integrationID: ClaudeProvider.ID,
      connection,
      status: { status: "needs_auth", message: WAITING },
    })

  yield* ctx.aisdk.hook(
    "sdk",
    (evt) =>
      Effect.sync(() => {
        if (evt.package !== ClaudeProvider.PACKAGE) return
        evt.sdk = { languageModel: (modelID: string) => new LockedModel(modelID) }
      }),
    { providerID: ClaudeProvider.ID },
  )
})

class LockedModel extends ClaudeAgentLanguageModel.Model {
  constructor(modelID: string) {
    super(modelID, { run: () => Promise.reject(new Error(ANSWER)) })
  }

  override doStream(): Promise<never> {
    return Promise.reject(new Error(ANSWER))
  }
}
