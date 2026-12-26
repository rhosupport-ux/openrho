/** @jsxImportSource @opentui/solid */
import path from "path"
import type { SessionInfo } from "@openrho/client"
import { Plugin } from "@openrho/plugin/tui"
import { displayLabel } from "@openrho/util/session-title-fallback"
import { measureEditText, type WidthMethod } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import type { PromptRef } from "../../component/prompt"
import { usePromptRef } from "../../context/prompt"
import { appendPrompt, emptyPrompt, type PromptInfo } from "../../prompt/history"
import { errorMessage } from "../../util/error"

/** "Write to @Name: " with the other chat behind the name, put in front of what already stands in the box. */
export function addressed(
  chat: Pick<SessionInfo, "id" | "title" | "parentID">,
  typed: PromptInfo,
  widthMethod: WidthMethod,
): PromptInfo {
  const before = "Write to "
  const name = `@${displayLabel(chat).replace(/\s+/g, " ").trim()}`
  const start = measureEditText(before, { widthMethod })
  const address = {
    ...emptyPrompt(),
    text: `${before}${name}: `,
    pasted: [
      {
        text: `@session:${chat.id}`,
        source: { start, end: start + measureEditText(name, { widthMethod }), text: name },
      },
    ],
  }

  return appendPrompt(address, typed, widthMethod, "")
}

/**
 * `/tell`: write to another chat. The person picks it and writes the rest; their own chat's agent passes it on with
 * its own tool, so the other chat sees which chat it came from.
 */
export function setupTell(context: Plugin.Context, screen: () => { box: { current?: PromptRef }; width: WidthMethod }) {
  const say = (message: string) => context.ui.toast.show({ message })
  let seen: ReturnType<typeof screen> | undefined

  async function tell() {
    const route = context.ui.router.current()
    const own = route.type === "session" ? route.sessionID : undefined
    const chats = await context.client.session
      .list({ limit: 50, order: "desc", parentID: null, archived: false })
      .then((listed) => listed.data.filter((chat) => chat.id !== own))
      .catch((cause: unknown) => {
        context.ui.toast.show({ message: errorMessage(cause), variant: "error" })
        return undefined
      })

    if (!chats) return
    if (chats.length === 0) return say("There is no other chat to write to yet.")
    const chosen = await context.ui.dialog.select({
      title: "Write to Another Chat",
      placeholder: "Search chats",
      options: chats.map((chat) => ({
        title: displayLabel(chat),
        value: chat.id,
        footer: path.basename(chat.location.directory),
      })),
    })
    const chat = chats.find((item) => item.id === chosen)
    const box = seen?.box.current

    if (!chat || !seen) return
    if (!box) return say("Open a chat first: the message is written there.")
    box.set(addressed(chat, box.current, seen.width))
    box.setMode("normal")
    box.focus()
  }

  context.ui.slot({
    append: "app",
    render() {
      seen = screen()
      context.keymap.layer(() => ({
        mode: "global",
        commands: [
          {
            id: "session.tell",
            title: "Write to another chat",
            description: "Pick a chat and write to it; this chat's agent passes it on",
            group: "Session",
            palette: true,
            slash: { name: "tell" },
            run: tell,
          },
        ],
      }))

      return null
    },
  })
}

export default Plugin.define({
  id: "openrho.tell",
  setup: (context) => setupTell(context, () => ({ box: usePromptRef(), width: useRenderer().widthMethod })),
})
