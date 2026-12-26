import { createMemo, Show } from "solid-js"
import type { OpenRhoInbox } from "../frame"
import { Glyph } from "../kit"
import type { Panel } from "../panel-model"
import { useT } from "../use-t"
import { chatsOf, rowCount } from "./model"
import "./for-you.css"

/** Between New chat and the chats: how many cards wait, and nothing at all while none does. */
export function ForYouRow(props: { inbox: OpenRhoInbox; panel?: Panel; navigate: (panel: Panel) => void }) {
  const t = useT()
  const count = createMemo(() => rowCount(chatsOf(props.inbox.entries())))
  const here = () => props.panel === "for-you"

  return (
    <Show when={count()}>
      {(value) => (
        <button
          type="button"
          class="rb-nv openrho-for-you"
          classList={{ "rb-on": here() }}
          aria-current={here() ? "page" : undefined}
          onClick={() => props.navigate("for-you")}
        >
          <Glyph name="star" />
          <span>{t("openrho.forYou")}</span>
          <small class="openrho-for-you-count">{value()}</small>
        </button>
      )}
    </Show>
  )
}
