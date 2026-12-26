import type { NoticeRulesRules } from "@openrho/client/promise"
import { NoticeRules } from "@openrho/schema/notice-rules"
import { createEffect, createResource, on, onCleanup, type Accessor } from "solid-js"
import { arrived } from "@/openrho/arrived"
import type { ServerSDK } from "@/runtime/server/client"

/** Whether a call from any server is held back now: in the quiet hours, and while calls are switched off. */
export const callHeld = (rules: NoticeRules.Rules | undefined) => !!rules && (!rules.kinds.call.on || quietNow(rules))

/** What a call sounds like: the sound chosen for it, else what a question sounds like. */
export const callSound = (
  rules: NoticeRules.Rules | undefined,
  sounds: { readonly questionsEnabled: () => boolean; readonly questions: () => string },
) => rules?.kinds.call.sound ?? (sounds.questionsEnabled() ? sounds.questions() : "none")

const quietNow = (rules: NoticeRules.Rules) => {
  const now = new Date()

  return NoticeRules.quietAt(rules.quiet, now.getHours() * 60 + now.getMinutes())
}

/**
 * How agents may reach the person, kept by the engine on this computer: Settings, the orb and the tools that ring read
 * the same. Undefined until it came, and on an older engine that knows none.
 */
export function createNoticeRules(sdk: Accessor<ServerSDK | undefined>) {
  const [rules, actions] = createResource<NoticeRulesRules | undefined, ServerSDK>(
    () => {
      const server = sdk()

      // Asked again after every reconnect: a change made meanwhile was not told.
      return server?.connection.status() === "connected" ? server : undefined
    },
    // One failed read must not end the quiet hours: what was known holds until the next.
    (server, { value }) => server.api.experimental.noticeRules.get().catch(() => value),
  )

  createEffect(
    on(sdk, (server) => {
      if (!server) return
      onCleanup(server.event.on("notice-rules.updated", () => void actions.refetch()))
      // A yes on the card of an agent that wants to call is one of these rules.
      onCleanup(server.event.on("permission.replied", () => void actions.refetch()))
    }),
  )

  const set = async (change: (api: ServerSDK["api"]["experimental"]["noticeRules"]) => Promise<NoticeRulesRules>) => {
    const server = sdk()

    if (server) actions.mutate(await change(server.api.experimental.noticeRules))
  }

  return {
    rules: () => arrived(rules),
    set,
    refetch: () => void actions.refetch(),
    /** Nothing sounds or pops up now. */
    quiet: () => {
      const known = arrived(rules)

      return !!known && quietNow(known)
    },
  }
}

export type NoticeRulesStore = ReturnType<typeof createNoticeRules>
