import { createEffect, on } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import { newChatDraft, useChatSide } from "./chat-side"
import { backTo, sideOf, type Side } from "./chat-side-model"
import type { OpenRhoInbox } from "./frame"
import { Tabs } from "./kit"

/**
 * Chat beside Code, under the lockup; in a window too narrow for the side bar, in its title strip. Pressing a side goes
 * back to the chat left open there, or to its new chat with what was typed in it.
 */
export function ChatOrCode(props: { inbox?: OpenRhoInbox; closePanel?: () => void }) {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const side = useChatSide()

  createEffect(() => {
    const inbox = props.inbox

    if (!inbox || inbox.loading()) return
    const before = inbox.entries().some((entry) => sideOf(entry.session.agent) === "code")

    // Nobody's chats are gone because a call was dropped: without an answer it stays unknown.
    if (before || inbox.answered()) side.note(before)
  })

  /** Chat stands in the server's own folder, Code in the folder used last. */
  const open = (next: Side) => {
    const conn = servers.list.find((item) => servers.current(item))

    if (!conn) return
    const key = ServerConnection.key(conn)
    const home = global.serverCtx(key)?.data.location.info()?.directory
    const last = tabs.lastTarget()
    const recent = last && last.server === key ? last.directory : undefined
    const directory = next === "chat" ? (home ?? recent) : (recent ?? home)

    if (directory) void tabs.startChat(newChatDraft(next, key, directory))
  }

  const press = (next: Side) => {
    if (next === side.side()) return
    side.press(next)
    props.closePanel?.()

    const back = backTo(
      side.left(next),
      (left) => global.serverCtx(left.server)?.data.session.get(left.sessionId),
      next,
    )

    if (back) tabs.select(tabs.addSessionTab(back))
    else open(next)
  }

  // Somebody says "Developer" in the first minute, after their first new chat was opened behind it.
  createEffect(
    on(
      side.turned,
      (next) => {
        if (next) open(next)
      },
      { defer: true },
    ),
  )

  return (
    <div class="openrho-sides">
      <Tabs
        label={language.t("openrho.sides")}
        value={side.side()}
        options={[
          { value: "chat" as const, label: language.t("openrho.side.chat") },
          { value: "code" as const, label: language.t("openrho.side.code") },
        ]}
        onChange={press}
      />
    </div>
  )
}
