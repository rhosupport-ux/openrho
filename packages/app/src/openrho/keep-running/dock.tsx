import { DockShell } from "@openrho/ui/dock-surface"
import { createEffect, Match, on, Show, Switch, type ParentProps } from "solid-js"
import { Button } from "../kit"
import { useT } from "../use-t"
import { dockOf } from "./model"
import { Standing } from "./standing"
import { useMoves } from "./use"
import "./keep.css"

/** The message box of a chat, and while the chat works elsewhere what stands in its place. */
export function KeepDock(props: ParentProps<{ sessionID: string | undefined; server: string }>) {
  const t = useT()
  const moves = useMoves()
  const moved = () => (props.sessionID ? moves.of(props.sessionID) : undefined)
  const dock = () => dockOf(moved(), props.server, moves.own())

  // Who watched it come home goes along; an old copy that is opened later stays, and says what it is.
  createEffect(
    on([dock, () => props.sessionID] as const, ([now, id], before) => {
      if (now === "old" && before?.[0] === "standing" && before[1] === id) moves.openHere(moved()!)
    }),
  )

  const Stand = (stand: { when: "standing" | "waiting" }) => (
    <Show when={dock() === stand.when && moved()}>
      {(now) => (
        <DockShell class="rb-app openrho-keep-dock">
          <Standing moved={now()} moves={moves} />
        </DockShell>
      )}
    </Show>
  )

  return (
    <>
      <Stand when="waiting" />
      <Switch fallback={props.children}>
        <Match when={dock() === "standing"}>
          <Stand when="standing" />
        </Match>
        <Match when={dock() === "old" && moved()}>
          {(now) => (
            <DockShell class="rb-app openrho-keep-dock">
              <div class="openrho-keep-standing">
                <div role="status">
                  <b>{t("openrho.keep.old", { name: now().machine.name })}</b>
                  <p>{t("openrho.keep.old.text")}</p>
                </div>
                <div class="or-row">
                  <Button kind="primary" onClick={() => moves.openHere(now())}>
                    {t("openrho.keep.openHere")}
                  </Button>
                </div>
              </div>
            </DockShell>
          )}
        </Match>
      </Switch>
    </>
  )
}
