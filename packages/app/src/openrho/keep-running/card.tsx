import { Show } from "solid-js"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { sessionTitle } from "@/session/title"
import { Button } from "../kit"
import { useT } from "../use-t"
import { onTheWay, placeOf, type Moved } from "./model"
import { useKeepSheet } from "./sheet"
import { Standing } from "./standing"
import { useMoves, type Moves } from "./use"
import "./keep.css"

/** Opens the sheet of a chat of the shown server, as its own menu does; not there where the chat cannot be moved. */
export function useKeepButton(sessionID: () => string | undefined): {
  moves: Moves
  moved: () => Moved | undefined
  can: () => boolean
  /** Whether the shown chat is the one on the server, not the copy here. */
  there: () => boolean
  open: () => void
} {
  const t = useT()
  const sdk = useServerSDK()
  const data = useData()
  const moves = useMoves()
  const open = useKeepSheet()
  const moved = () => (sessionID() ? moves.of(sessionID()!) : undefined)

  return {
    moves,
    moved,
    there: () => sdk.scope !== moves.scope(),
    can: () => moves.can() && !!sessionID() && (sdk.scope === moves.scope() || !!moved()),
    open() {
      const id = sessionID()

      if (id) open({ sessionID: id, title: sessionTitle(data.session.get(id)?.title) || t("openrho.untitled") })
    },
  }
}

/** What an agent answers to "keep this running": nothing has moved, and the press is the person's. */
export function KeepCard(props: { sessionID: string }) {
  const t = useT()
  const keep = useKeepButton(() => props.sessionID)
  const away = () => {
    const moved = keep.moved()

    return moved && (placeOf(moved) === "there" || onTheWay(moved)) ? moved : undefined
  }

  return (
    <section class="rb-card rb-pad openrho-keep" data-component="openrho-keep-card">
      <Show when={away()} fallback={<Ask can={keep.can()} open={keep.open} />}>
        {(moved) => <Standing moved={moved()} moves={keep.moves} inIt={keep.there()} />}
      </Show>
    </section>
  )

  function Ask(ask: { can: boolean; open: () => void }) {
    return (
      <div class="openrho-keep-none">
        <b>{t("openrho.keep.card")}</b>
        <p>{t(ask.can ? "openrho.keep.card.text" : "openrho.keep.card.other")}</p>
        <Show when={ask.can}>
          <Button kind="primary" onClick={ask.open}>
            {t("openrho.keep.menu")}
          </Button>
        </Show>
      </div>
    )
  }
}
