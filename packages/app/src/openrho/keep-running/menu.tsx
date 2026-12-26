import { Menu } from "@openrho/ui/menu"
import { Show } from "solid-js"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { sessionLabel } from "@/session/title"
import { useT } from "../use-t"
import { placeOf } from "./model"
import { useKeepSheet } from "./sheet"
import { useMoves } from "./use"

/** "Keep It Running", in the menu of a chat of this computer; on a chat that moved, where it is and the way back. */
export function KeepMenuItem(props: { entry: InboxEntry }) {
  const t = useT()
  const moves = useMoves()
  const open = useKeepSheet()
  const moved = () => moves.of(props.entry.session.id)
  const offered = () =>
    moves.can() && !props.entry.session.parentID && (props.entry.server === moves.own() || !!moved())

  return (
    <Show when={offered()}>
      <Menu.Item onSelect={() => open({ sessionID: props.entry.session.id, title: sessionLabel(props.entry.session) })}>
        {t(placeOf(moved()) === "here" ? "openrho.keep.menu" : "openrho.keep.menu.away")}
      </Menu.Item>
      <Menu.Separator />
    </Show>
  )
}
