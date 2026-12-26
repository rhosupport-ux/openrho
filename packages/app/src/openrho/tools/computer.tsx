import { createResource, createSignal, Match, Show, Switch } from "solid-js"
import { useServerSDK } from "@/runtime/server/client"
import { Button, Failed, Loading } from "../kit"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import { MARKS } from "./marks"
import { Room, type Desk } from "./parts"

/**
 * Computer use is DriveRho, our own free program. OpenRho has it as an add-on with its own copy: not here it can be got
 * with one press, off it can be turned on, and on it a chat starts with it.
 */
export function ComputerScreen(props: { desk: Desk; close: () => void }) {
  const t = useT()
  const addon = useServerSDK().api.experimental.config.addon
  const chat = useNewChat(props.close)
  const [list, listActions] = createResource(() => addon.list())
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const part = () => (list.error ? undefined : list.latest)?.items.find((item) => item.name === "driverho")

  const change = async (run: () => ReturnType<typeof addon.list>) => {
    setBusy(true)
    setFailed(false)
    const next = await run().catch(() => undefined)
    setBusy(false)

    if (next) listActions.mutate(next)
    else setFailed(true)
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.computer")}
      line={t("openrho.tools.computer.line")}
      idle={false}
      stage={
        <>
          <img class="or-room-program" src={MARKS.computer} alt="" />
          <header class="or-room-first">
            <h2>{t("openrho.tools.computer")}</h2>
            <p>{t("openrho.tools.computer.line")}</p>
          </header>
        </>
      }
    >
      <Switch fallback={<Loading rows={1} />}>
        <Match when={list.error || (list.latest && !part())}>
          <Failed text={t("openrho.tools.computer.none")} onRetry={() => void listActions.refetch()} />
        </Match>
        <Match when={part()}>
          {(now) => (
            <div class="or-room-go">
              <span class="or-lead" role={failed() ? "alert" : undefined}>
                {t(failed() ? "openrho.tools.computer.failed" : "openrho.tools.computer.free")}
              </span>
              <Show
                when={now().installed !== undefined}
                fallback={
                  <Button
                    kind="primary"
                    busy={busy()}
                    onClick={() => void change(() => addon.install({ name: "driverho" }))}
                  >
                    {t("openrho.tools.computer.get")}
                  </Button>
                }
              >
                <Show
                  when={now().on}
                  fallback={
                    <Button
                      kind="primary"
                      busy={busy()}
                      onClick={() => void change(() => addon.turn({ name: "driverho", on: true }))}
                    >
                      {t("openrho.tools.computer.on")}
                    </Button>
                  }
                >
                  <Button kind="primary" onClick={() => chat({ prompt: t("openrho.tools.computer.ask") })}>
                    {t("openrho.tools.computer.start")}
                  </Button>
                </Show>
              </Show>
            </div>
          )}
        </Match>
      </Switch>
    </Room>
  )
}
