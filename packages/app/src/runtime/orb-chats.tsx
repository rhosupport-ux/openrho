import { useNavigate } from "@solidjs/router"
import { createResource, For, onCleanup, onMount, Show } from "solid-js"
import { sessionTitle } from "@/session/title"
import { sessionHref } from "@/shell/routes/session"
import { useData, useServer } from "./server/current"
import { useServerSDK } from "./server/client"

/** The last chats, under the orb's chat box: one press goes on with one. */
export function OrbChats() {
  const sdk = useServerSDK()
  const server = useServer()
  const data = useData()
  const navigate = useNavigate()
  const [chats, { refetch }] = createResource(() =>
    sdk.api.session.list({ limit: 3, parentID: null, archived: false }).then(
      (page) => page.data,
      () => [],
    ),
  )

  // The bar is loaded before it is shown, and chats move on while it is away.
  onMount(() => {
    const again = () => void refetch()
    window.addEventListener("focus", again)
    onCleanup(() => window.removeEventListener("focus", again))
  })

  return (
    <Show when={chats.latest?.length}>
      <div data-slot="orb-chats">
        <For each={chats.latest}>
          {(chat) => (
            <button
              type="button"
              data-running={data.session.active().includes(chat.id) ? "" : undefined}
              onClick={() => navigate(sessionHref(server.key, chat.id))}
            >
              {sessionTitle(chat.title)}
            </button>
          )}
        </For>
      </div>
    </Show>
  )
}
