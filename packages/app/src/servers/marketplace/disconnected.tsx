import { useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { parseClientSlashCommand } from "@/composer/client-slash-command"
import { OpenRhoMark } from "@/openrho/brand"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { DialogServer } from "@/servers/connect/dialog"
import { useCommand } from "@/shell/commands/command"
import { serverMarketplaceSlash } from "./command"

export function DisconnectedChat(props: { server?: ServerConnection.Http }) {
  const language = useLanguage()
  const command = useCommand()
  const dialog = useDialog()
  const [chat, setChat] = createStore<{ draft: string; messages: string[] }>({ draft: "", messages: [] })
  let thread: HTMLDivElement | undefined

  const seeServers = () => void command.trigger(serverMarketplaceSlash.id, "slash")

  const connect = () => {
    const server = props.server
    void dialog.show(() => <DialogServer mode={server ? "edit" : "add"} server={server} />)
  }

  const submit = () => {
    const text = chat.draft.trim()

    if (!text) return

    setChat("draft", "")

    if (parseClientSlashCommand([serverMarketplaceSlash], text)) return seeServers()

    // With no server there is no session or model transport. The attempted message and note are local to this chat.
    setChat("messages", [...chat.messages, text])

    if (thread) thread.scrollTop = thread.scrollHeight
  }

  return (
    <section class="server-free-chat" aria-label={language.t("openrho.engine.title")}>
      <div class="server-free-thread" role="log" ref={thread} aria-live="polite">
        <Show when={!chat.messages.length}>
          <div class="server-free-title">
            <OpenRhoMark />
            <h1>{language.t("openrho.engine.title")}</h1>
          </div>
        </Show>
        <For each={chat.messages}>
          {(message) => (
            <div class="server-free-entry">
              <p class="server-free-message">{message}</p>
              <p>{language.t("openrho.engine.missing")}</p>
              <div class="server-free-actions">
                <button class="rb-btn rb-primary" type="button" onClick={seeServers}>
                  {language.t("openrho.servers.see")}
                </button>
                <button class="rb-btn" type="button" onClick={connect}>
                  {language.t("openrho.engine.connect")}
                </button>
              </div>
            </div>
          )}
        </For>
      </div>
      <form
        class="server-free-composer"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <textarea
          rows="2"
          aria-label={language.t("openrho.engine.message")}
          placeholder={language.t("openrho.engine.message")}
          value={chat.draft}
          onInput={(event) => setChat("draft", event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
            event.preventDefault()
            submit()
          }}
        />
        <button
          class="rb-btn rb-primary"
          type="submit"
          disabled={!chat.draft.trim()}
          aria-label={language.t("openrho.engine.send")}
        >
          <Icon name="arrow-up" size="small" />
        </button>
      </form>
    </section>
  )
}
