import { For, onCleanup, onMount, Show } from "solid-js"
import { Button } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { useLanguage } from "@/runtime/i18n/language"
import { findLines, onlyUnread, type FindLine, type PrivateHold } from "./private-hold"
import "@/openrho/openrho.css"

/**
 * The one card before a message with private things goes: what is in it, by its last four digits or its file name, the
 * company's model that would read it, and the three answers. Escape closes it and keeps everything as it is.
 */
export function PrivateCard(props: { hold: PrivateHold }) {
  const t = useT()
  const language = useLanguage()

  const words = (line: FindLine) =>
    t(
      line.key,
      "count" in line.params
        ? { ...line.params, count: new Intl.NumberFormat(language.intl()).format(Number(line.params.count)) }
        : line.params,
    )

  // The keymap reads Escape in the capture phase on the document root, so this one comes first.
  const onKey = (event: KeyboardEvent) => {
    // Without a card, Escape is everybody else's: it stops a run and closes a menu.
    if (event.key !== "Escape" || event.defaultPrevented || !props.hold.asking()) return
    event.preventDefault()
    event.stopPropagation()
    props.hold.close()
  }

  onMount(() => window.addEventListener("keydown", onKey, true))
  onCleanup(() => window.removeEventListener("keydown", onKey, true))

  return (
    <Show when={props.hold.asking()}>
      {(ask) => (
        <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-private" role="alert">
          <div class="rb-grow flex min-w-0 flex-col gap-1">
            <b>{t(onlyUnread(ask().finds) ? "openrho.private.title.unread" : "openrho.private.title")}</b>
            <ul class="m-0 flex max-h-[30vh] list-disc flex-col gap-0.5 overflow-y-auto ps-5 text-[13px] leading-[var(--line-height-compact)]">
              <For each={findLines(ask().finds)}>{(line) => <li>{words(line)}</li>}</For>
            </ul>
            <small class="text-v2-text-text-muted">
              {t("openrho.private.read", { model: ask().model, provider: ask().provider })}
            </small>
          </div>
          <div class="or-row">
            <Button kind="primary" small onClick={() => props.hold.answer("send")}>
              {t("openrho.private.send")}
            </Button>
            <Button small onClick={() => props.hold.answer("take-out")}>
              {t("openrho.private.takeOut")}
            </Button>
            <Button small onClick={() => props.hold.answer("local")}>
              {t("openrho.private.local")}
            </Button>
          </div>
        </div>
      )}
    </Show>
  )
}
