import { useLanguage } from "@/runtime/i18n/language"
import { CHAT_AGENT } from "./chat-side-model"

/** What the person calls an agent: the one that comes with OpenRho is Rho, any other goes by its own name. */
export function useAgentName() {
  const language = useLanguage()

  return (id: string | undefined, name?: string) => {
    // The chat agent is Rho too: on the Chat side a person never reads an agent id.
    if (!id || id === "build" || id === CHAT_AGENT) return language.t("openrho.agent.rho")

    // Chats brought over from another program carry its name.
    if (id === "claude-code") return "Claude"
    const shown = name || id

    return shown[0].toUpperCase() + shown.slice(1)
  }
}
