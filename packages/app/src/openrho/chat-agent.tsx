import { createMemo, Show } from "solid-js"
import { useData } from "@/runtime/server/current"
import { useSessionLayout } from "@/session/session-layout"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useAgentName } from "./agent-name"
import { CHAT_AGENT, ownAgents, talksTo } from "./chat-side-model"
import { useChatSide } from "./chat-side"
import { goTo } from "./go"
import { Chips } from "./kit"
import { AgentFace } from "./places/agents"
import { useT } from "./use-t"

/** Who a chat of Chat is with: Rho, or an agent the person made. A new chat takes the one last chosen. */
export function useChatAgent() {
  const data = useData()
  const place = useWorkspaceLocation()
  const layout = useSessionLayout()
  const side = useChatSide()
  const name = useAgentName()
  const all = createMemo(() => ownAgents(data.location.agent.list({ directory: place().directory }) ?? []))

  const current = () => {
    const session = layout.params.id ? data.session.get(layout.params.id) : undefined
    const id = layout.params.id ? talksTo(session?.metadata) : side.agent()

    return all().find((agent) => agent.id === id)
  }

  return {
    all,
    current,
    /** The name to show for this agent id: in Chat, that of whom the chat is with. */
    name: (id: string | undefined) => {
      const own = id === CHAT_AGENT ? current() : undefined

      return own ? name(own.id, own.name) : name(id)
    },
  }
}

/** The choice at the top of a new chat. Somebody with no agent of their own only reads that they could make one. */
export function ChatWith() {
  const t = useT()
  const side = useChatSide()
  const name = useAgentName()
  const chat = useChatAgent()

  return (
    <div class="or-chat-with">
      <Show when={chat.all().length > 0}>
        <Chips
          label={t("openrho.chatWith")}
          value={chat.current()?.id ?? CHAT_AGENT}
          options={[
            { value: CHAT_AGENT, label: name(CHAT_AGENT) },
            ...chat.all().map((agent) => ({ value: String(agent.id), label: name(agent.id, agent.name) })),
          ].map((item) => ({
            value: item.value,
            label: (
              <>
                <AgentFace id={item.value === CHAT_AGENT ? "build" : item.value} />
                {item.label}
              </>
            ),
          }))}
          onChange={(id) => side.talkTo(id === CHAT_AGENT ? undefined : id)}
        />
      </Show>
      <Show when={chat.current()}>
        {(own) => <p class="rb-note">{t("openrho.chatWith.limits", { agent: name(own().id, own().name) })}</p>}
      </Show>
      <button
        type="button"
        class="rb-link"
        onClick={() => (chat.all().length ? goTo("agents") : goTo("agents", "new"))}
      >
        {t(chat.all().length ? "openrho.chatWith.manage" : "openrho.chatWith.make")}
      </button>
    </div>
  )
}
