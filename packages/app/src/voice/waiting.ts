import type { FormInfo, SessionInfo } from "@openrho/client/promise"
import { asksSecret } from "@openrho/util/asks-secret"
import type { ServerCtx } from "@/runtime/server/runtime"

// What chats wait for, as a talk may see and answer it. A request that blocks a tool call always belongs to a chat
// that runs, and the server lists those in one call.

type Api = ServerCtx["sdk"]["api"]

/**
 * Only the question an agent put to the person. Every other form hands something out (a connector, an app, a sign-in,
 * a ring), and a heard yes never does that. Permissions are never answered by voice. Nor is a question for a password
 * or a key: the answer would be said aloud, to the ears and to the talk's model.
 */
export const voiceable = (form: FormInfo) =>
  form.metadata?.kind === "question" &&
  form.title === "Questions" &&
  form.fields.every(
    (field) => field.type !== "external" && ![field.title, field.description].some((words) => words && asksSecret(words)),
  )

/** The running chats, each with the chat it works for. */
async function running(api: Api, signal: AbortSignal) {
  const active = Object.keys(await api.session.active({ signal }))

  const root = async (session: SessionInfo): Promise<string> =>
    session.parentID ? root(await api.session.get({ sessionID: session.parentID }, { signal })) : session.id

  return Promise.all(
    active.map(async (sessionID) => ({
      sessionID,
      root: await api.session.get({ sessionID }, { signal }).then(root),
    })),
  )
}

async function pending(api: Api, sessionID: string, signal: AbortSignal) {
  const [forms, permissions] = await Promise.all([
    api.session.form.list({ sessionID }, { signal }),
    api.permission.list({ sessionID }, { signal }),
  ])

  return { forms, permissions }
}

/** Which chats run, which wait for the person, and which could not be asked about. */
export async function chatStates(api: Api, signal: AbortSignal) {
  const states = { running: new Set<string>(), waiting: new Set<string>(), unknown: new Set<string>(), lost: false }
  const chats = await running(api, signal).catch(() => undefined)

  if (!chats) return { ...states, lost: true }

  await Promise.all(
    chats.map(async (chat) => {
      states.running.add(chat.root)

      const found = await pending(api, chat.sessionID, signal).catch(() => undefined)

      if (!found) return states.unknown.add(chat.root)

      if (found.forms.length || found.permissions.length) states.waiting.add(chat.root)
    }),
  )

  return states
}

/** Everything a chat and its subagents wait for. */
export async function chatRequests(api: Api, sessionID: string, signal: AbortSignal) {
  const chats = await running(api, signal)
  const family = new Set([sessionID, ...chats.filter((chat) => chat.root === sessionID).map((chat) => chat.sessionID)])
  const found = await Promise.all([...family].map((id) => pending(api, id, signal)))

  return {
    forms: found.flatMap((item) => item.forms),
    permissions: found.flatMap((item) => item.permissions),
  }
}

/** A question as the talk reads it out and fills it in. */
export const spokenQuestion = (form: FormInfo) => ({
  form_id: form.id,
  fields: form.fields.flatMap((field) => {
    if (field.type === "external" || field.hidden) return []

    return [
      {
        key: field.key,
        title: field.title,
        asks: field.description,
        type: field.type,
        options:
          "options" in field
            ? field.options?.map((option) => ({ value: option.value, label: option.label }))
            : undefined,
        when: field.when,
      },
    ]
  }),
})
