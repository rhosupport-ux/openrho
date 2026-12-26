import { For, Show, type Accessor } from "solid-js"
import { createLoadingPresence } from "./loading"
import { useT } from "./use-t"
import "./loading.css"

/**
 * An opened chat before its first message: grey shapes in the form of a chat, a message at the right and three lines
 * of an answer at the left, twice. It shows only while nothing of the chat is there yet; old messages show at once.
 */
export function ChatLoading(props: { visible: Accessor<boolean> }) {
  const t = useT()
  const loading = createLoadingPresence(props.visible)

  return (
    <Show when={loading.present()}>
      <div
        data-component="chat-shapes"
        data-slot="openrho-chat-shapes"
        data-visible={loading.shown() || undefined}
        role="status"
        aria-label={t("openrho.panel.loading")}
      >
        <div class="or-chat-shapes" aria-hidden="true">
          <For each={[0, 1]}>
            {() => (
              <>
                <div class="or-chat-shape-ask">
                  <span class="or-sk" />
                </div>
                <div class="or-chat-shape-answer">
                  <span class="or-sk" style={{ width: "92%" }} />
                  <span class="or-sk" style={{ width: "84%" }} />
                  <span class="or-sk" style={{ width: "57%" }} />
                </div>
              </>
            )}
          </For>
        </div>
      </div>
    </Show>
  )
}
