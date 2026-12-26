import { useServer } from "@/runtime/server/current"
import { useLayout } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { newChatDraft, useChatSide } from "./chat-side"
import { CHAT_AGENT } from "./chat-side-model"
import { wantAgent } from "./next-agent"

/** The person's home folder, or where the server starts when it is not in a usual place. */
export const homeFolder = (server: ReturnType<typeof useServer>) =>
  server.ctx.sync.data.path.home || server.ctx.sync.data.path.directory

/** The folder new work starts in: the last chat's, else the chosen project's, else the person's home folder. */
export function useFolder() {
  const server = useServer()
  const tabs = useTabs()
  const layout = useLayout()

  return () => {
    const last = tabs.lastTarget()
    const chosen = layout.home.selection()

    // Any of them is an empty string until it is known.
    return (
      (last?.server === server.key && last.directory) ||
      (chosen.server === server.key && chosen.directory) ||
      homeFolder(server) ||
      undefined
    )
  }
}

/** Opens a chat in the window. */
export function useOpenChat(close: () => void) {
  const server = useServer()
  const tabs = useTabs()

  return (id: string) => {
    const tab = tabs.addSessionTab({ server: server.key, sessionId: id })
    tabs.rememberSessionRoute(tab, id)
    tabs.select(tab)
    close()
  }
}

/** A new chat, with the agent and the words already chosen. Nothing is sent before the person does. */
export function useNewChat(close: () => void) {
  const server = useServer()
  const tabs = useTabs()
  const folder = useFolder()
  const side = useChatSide()

  return (input: { agent?: string; prompt?: string; directory?: string } = {}) => {
    const chat = side.side() === "chat"
    // A Chat chat stands in the server's own folder; its own is made when the first thing is sent.
    const directory = (chat ? homeFolder(server) : undefined) || input.directory || folder()

    if (!directory) return

    if (chat) {
      // A chat of the Chat side is with Rho or with one agent of the person's own; Rho is not an agent of theirs.
      if (input.agent) side.talkTo(input.agent === "build" || input.agent === CHAT_AGENT ? undefined : input.agent)
      void tabs.newDraft(newChatDraft("chat", server.key, directory), input.prompt)
      close()

      return
    }

    if (input.agent) wantAgent(input.agent)
    void tabs.newDraft({ server: server.key, directory, worktree: directory }, input.prompt)
    close()
  }
}
