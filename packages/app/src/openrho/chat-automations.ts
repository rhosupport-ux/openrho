import type { AutomationInfo, OpenRhoClient, SessionInfo } from "@openrho/client/promise"

type Api = {
  readonly guard: Pick<OpenRhoClient["guard"], "chat" | "chooseChat">
  readonly session: Pick<OpenRhoClient["session"], "create" | "remove">
  readonly experimental: {
    readonly automation: Pick<OpenRhoClient["experimental"]["automation"], "create" | "pause" | "delete">
  }
}

const target = (row: AutomationInfo) => (row.action.type === "prompt" ? row.action.to.session : undefined)

/** Whether an automation with a run to come fails without this chat: it writes there, or that chat stands for it. */
export const needsChat = (row: AutomationInfo, sessionID: string) =>
  row.status !== "done" && (target(row) === sessionID || row.sessionID === sessionID)

/** One that waits for an event is only ever made by an agent in a chat, so it goes with its chat. */
export const canMove = (row: AutomationInfo) => row.trigger.type !== "event"

/** On a chat: the chat whose words it follows, which limits how freely it works (core's SessionLetter.fromKey). */
const LIMIT = "openrho/from"

/**
 * Lets the new chat work exactly as freely as the old one, never more. The choice made for every chat holds in both by
 * itself; copied, "Just go" would lose the few things it still asks. What held before an hour of "Just go", or without
 * the limit of another chat, cannot be read from here: then it asks first.
 */
async function sameFreedom(api: Api, chat: SessionInfo, own: SessionInfo) {
  const kept = await api.guard.chat({ sessionID: chat.id })

  if (kept.from !== "chat") return

  const known = kept.now.until === undefined && chat.metadata?.[LIMIT] === undefined

  await api.guard.chooseChat({ sessionID: own.id, choice: known ? kept.now : { mode: "ask" } })
}

/**
 * Gives an automation a chat of its own before the one it needs is deleted. An automation's chat cannot be changed, so
 * it is made again, as Automations does when a person edits one; the old one goes only when the new one stands.
 */
export async function moveOut(api: Api, row: AutomationInfo, chat: SessionInfo) {
  const limit = chat.metadata?.[LIMIT]

  const own = await api.session.create({
    title: row.name,
    agent: chat.agent,
    model: chat.model,
    permissions: chat.permissions,
    metadata: limit === undefined ? undefined : { [LIMIT]: limit },
    location: { directory: row.directory },
  })

  const again = async () => {
    // Before the automation: it may be due at once.
    await sameFreedom(api, chat, own)

    return api.experimental.automation.create({
      sessionID: row.sessionID === chat.id ? own.id : row.sessionID,
      name: row.name,
      directory: row.directory,
      trigger: row.trigger.type === "event" ? row.trigger : { ...row.trigger, tz: row.tz },
      action:
        row.action.type === "prompt" && target(row) === chat.id
          ? { ...row.action, to: { session: own.id } }
          : row.action,
      expires: row.expires === undefined ? undefined : new Date(row.expires).toISOString(),
    })
  }

  const made = await again().catch(async (cause) => {
    await api.session.remove({ sessionID: own.id }).catch(() => undefined)
    throw cause
  })

  if (row.status === "paused") await api.experimental.automation.pause({ automationID: made.id })
  await api.experimental.automation.delete({ automationID: row.id })
}
