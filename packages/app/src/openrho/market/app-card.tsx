import { createSignal, Match, Show, Switch } from "solid-js"
import { apps } from "@/marketplace/connect-apps"
import type { AppState, YourApp } from "@/marketplace/your-apps-model"
import { Button, Sheet, Tag } from "../kit"
import { Logo } from "../logo"
import { useT } from "../use-t"
import { Tile } from "./tile"

const [runner] = apps

/** One of the person's own apps: what the agent can do with it, where the connection stands, and the way on. */
export function AppCard(props: {
  app: YourApp
  state: AppState
  /** They are signed in at the service that runs the connections, so only the app itself still asks. */
  signedIn: boolean
  /** Not known yet, or something else is being changed. */
  busy?: boolean
  connect: () => void
  /** Opens the page they left again. */
  reopen: () => void
  cancel: () => void
  disconnect: () => void
  /** Asks for something with it in a new chat. */
  use?: () => void
}) {
  const t = useT()
  const [sheet, setSheet] = createSignal<"connect" | "leave">()
  const does = () => t(`openrho.apps.${props.app.slug}`)
  const words = () => ({ name: props.app.name, asks: props.app.asks, runner: runner.name })

  const said = () =>
    props.state === "off" || props.state === "connected" ? does() : t(`openrho.apps.said.${props.state}`, words())

  return (
    <>
      <Tile
        icon={<Logo name={props.app.name} />}
        title={props.app.name}
        detail={said()}
        bad={props.state === "refused"}
        live
        end={
          <Switch>
            <Match when={props.state === "off"}>
              <Button
                small
                disabled={props.busy}
                label={t("openrho.conn.app.title", words())}
                onClick={() => setSheet("connect")}
              >
                {t("openrho.conn.app.connect")}
              </Button>
            </Match>
            <Match when={props.state === "refused"}>
              <Button small disabled={props.busy} onClick={() => props.connect()}>
                {t("openrho.moment.again")}
              </Button>
            </Match>
            <Match when={props.state === "connected"}>
              <Tag tone="green">{t("openrho.apps.connected")}</Tag>
            </Match>
          </Switch>
        }
        under={
          <Show when={["joining", "waiting", "unfinished", "connected"].includes(props.state)}>
            <span class="or-row or-app-acts">
              <Show when={props.state === "waiting"}>
                <Button small onClick={() => props.reopen()}>
                  {t("openrho.apps.again")}
                </Button>
              </Show>
              <Show when={props.state === "unfinished"}>
                <Button small onClick={() => props.reopen()}>
                  {t("openrho.apps.finish")}
                </Button>
              </Show>
              <Show when={props.state === "connected" && props.use}>
                <Button small onClick={() => props.use?.()}>
                  {t("openrho.conn.app.use")}
                </Button>
              </Show>
              <Show
                when={props.state === "connected"}
                fallback={
                  <Button small kind="plain" onClick={() => props.cancel()}>
                    {t("openrho.moment.cancel")}
                  </Button>
                }
              >
                <Button
                  small
                  kind="plain"
                  label={t("openrho.apps.leave.title", words())}
                  onClick={() => setSheet("leave")}
                >
                  {t("openrho.apps.leave")}
                </Button>
              </Show>
            </span>
          </Show>
        }
      />
      <Show when={sheet()} keyed>
        {(kind) => (
          <Sheet
            title={t(kind === "leave" ? "openrho.apps.leave.title" : "openrho.conn.app.title", words())}
            onClose={() => setSheet(undefined)}
          >
            <Show when={kind === "connect"} fallback={<p>{t("openrho.apps.leave.text", words())}</p>}>
              <p>{t("openrho.apps.ask.text", words())}</p>
              <ol class="or-app-steps">
                <Show when={!props.signedIn}>
                  <li>{t("openrho.apps.ask.runner", words())}</li>
                </Show>
                <li>{t("openrho.apps.ask.app", words())}</li>
                <li>{t("openrho.apps.ask.back")}</li>
              </ol>
            </Show>
            <div class="or-row">
              <Button onClick={() => setSheet(undefined)}>
                {t(kind === "leave" ? "openrho.apps.keep" : "openrho.apps.notNow")}
              </Button>
              <Button
                kind="primary"
                onClick={() => {
                  // Closed first: the browser opens next and the sheet would cover the card that says so.
                  setSheet(undefined)

                  if (kind === "leave") props.disconnect()
                  else props.connect()
                }}
              >
                {t("openrho.apps.browser")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
    </>
  )
}
