import { createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { sessionTitle } from "@/session/title"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { cutOff } from "./cut-off"
import type { OpenRhoInbox } from "./frame"
import { Button } from "./kit"
import { useT } from "./use-t"

const CLOSED = "openrho.cut-off.closed"

/** So many are named; the rest are counted. All of them stand in the list below too. */
const NAMED = 3

/**
 * One card for all chats that were cut off when OpenRho stopped. None goes on by itself: each opens from here and has
 * its own Continue. A single one says so in its own chat, so it needs no card.
 */
export function CutOffCard(props: { inbox: OpenRhoInbox; closePanel: () => void }) {
  const t = useT()
  const language = useLanguage()
  const [closed, setClosed] = createSignal((localStorage.getItem(CLOSED) ?? "").split(" "))

  // Which chat and when it stopped, by the clock of its own computer.
  const mark = (entry: InboxEntry) => `${entry.session.id}:${entry.session.time.idle}`

  const all = () =>
    props.inbox.entries().filter(
      (entry) =>
        entry.session.time.archived === undefined &&
        cutOff({
          status: entry.status,
          outcome: entry.session.outcome,
          messages: entry.ctx.data.session.message.list(entry.session.id),
          listed: entry.session.state,
        }),
    )

  const chats = () => all().filter((entry) => !closed().includes(mark(entry)))

  const open = (entry: InboxEntry) => {
    props.closePanel()
    props.inbox.open(entry)
  }

  const close = () => {
    const marks = all().map(mark)
    localStorage.setItem(CLOSED, marks.join(" "))
    setClosed(marks)
  }

  return (
    <Show when={chats().length > 1}>
      <section class="rb-card rb-pad openrho-cut-off" data-component="openrho-cut-off" role="status">
        <b>{language.plural("openrho.cutOff.title", chats().length, { count: chats().length })}</b>
        <small>{t("openrho.cutOff.body")}</small>
        <For each={chats().slice(0, NAMED)}>
          {(entry) => (
            <button type="button" class="openrho-cut-off-chat" onClick={() => open(entry)}>
              {sessionTitle(entry.session.title) || t("openrho.untitled")}
            </button>
          )}
        </For>
        <div class="openrho-cut-off-foot">
          <Show when={chats().length > NAMED}>
            <small>{t("openrho.live.more", { count: chats().length - NAMED })}</small>
          </Show>
          <span class="rb-grow" />
          <Button kind="plain" small onClick={close}>
            {t("common.dismiss")}
          </Button>
        </div>
      </section>
    </Show>
  )
}
