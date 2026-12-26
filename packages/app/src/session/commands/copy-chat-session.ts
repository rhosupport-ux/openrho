import { writeClipboard } from "@openrho/session-ui/copy"
import { useAgentName } from "@/openrho/agent-name"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import type { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { showToast } from "@/shell/notifications/toast"
import { copySessionChat } from "./copy-chat"

/** Puts the whole chat on the clipboard as Markdown, and says "Copied" the way the app copies anything else. */
export function useCopySessionChat() {
  const global = useGlobal()
  const language = useLanguage()
  const platform = usePlatform()
  const agentName = useAgentName()

  return (target: { server: ServerConnection.Key; sessionID: string }) =>
    copySessionChat({
      api: global.serverCtx(target.server)?.sdk.api,
      sessionID: target.sessionID,
      labels: {
        you: language.t("common.you"),
        agent: agentName,
        from: (name) => language.t("openrho.chat.from", { name }),
        attachment: (name) => language.t("session.copyChat.attachment", { name }),
      },
      write: async (text) => {
        if (platform.writeClipboardText) return void (await platform.writeClipboardText(text))

        if (!(await writeClipboard(text))) throw new Error(language.t("provider.connect.copyFailed"))
      },
      notify: (outcome) => {
        if (outcome.type === "copied")
          return showToast({
            variant: "success",
            icon: "circle-check",
            title: language.t("common.copied"),
            description: language.t("toast.session.copyChat.success.description"),
          })

        // An empty chat is not a failure: there is nothing to copy, and nothing was copied.
        if (outcome.type === "empty")
          return showToast({
            title: language.t("toast.session.copyChat.empty.title"),
            description: language.t("toast.session.copyChat.empty.description"),
          })

        showToast({
          variant: "error",
          title: language.t("toast.session.copyChat.failed.title"),
          description: outcome.message ?? language.t("toast.session.copyChat.failed.description"),
        })
      },
    })
}
