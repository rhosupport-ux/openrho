import { createMemo, createResource, createSignal, onCleanup, Show, type Component } from "solid-js"
import { Switch } from "@openrho/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { SettingsList } from "@/settings/list"
import { useSettings } from "@/settings/model"
import { SettingsRow } from "@/settings/row"
import { rhoNews } from "./rho-news"

const ORB = "rho-orb"

/** The add-on "Rho orb", switched where a person looks for news; Marketplace > Add-ons has the same one. */
export const RhoOnDesktop: Component = () => {
  const servers = useServers()
  const global = useGlobal()

  // Add-ons belong to this computer, so to the app's own engine, whichever server is on screen.
  const own = createMemo(() => {
    const conn = servers.list.find(ServerConnection.builtin)

    return conn && global.serverCtx(ServerConnection.key(conn))?.sdk
  })

  return (
    <Show when={own()} keyed>
      {(sdk) => <RhoSwitch sdk={sdk} />}
    </Show>
  )
}

const RhoSwitch: Component<{ sdk: ServerSDK }> = (props) => {
  const language = useLanguage()
  const settings = useSettings()
  const addon = props.sdk.api.experimental.config.addon
  const [list, actions] = createResource(() => addon.list())
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal<string>()
  // Read before it is there, it would blank the whole settings screen until the list came.
  const loaded = () => list.state === "ready" || list.state === "refreshing"
  const orb = () => (loaded() ? list.latest : undefined)?.items.find((item) => item.name === ORB)

  // A right click on Rho itself also turns it off.
  const refresh = () => void (busy() || actions.refetch())
  window.addEventListener("focus", refresh)
  onCleanup(() => window.removeEventListener("focus", refresh))

  const row = () => {
    const now = orb()

    return now && rhoNews(now).offered ? { on: rhoNews(now).on } : undefined
  }

  const turn = async (on: boolean) => {
    const now = orb()

    if (!now || busy()) return
    setBusy(true)
    setFailed(undefined)

    try {
      // An older one cannot tell news yet, so switching on also brings the new one.
      const fetched = on && (now.installed === undefined || now.update) ? await addon.install({ name: ORB }) : undefined
      const done = fetched?.items.find((item) => item.name === ORB)?.on === on
      actions.mutate(done ? fetched : await addon.turn({ name: ORB, on }))

      if (!on) return
      // Off until now, so Rho would stand there and say nothing when a chat is done. Both switches are just above.
      settings.notifications.setAgent(true)
      settings.notifications.setErrors(true)
    } catch (error) {
      setFailed(formatServerError(error, language.t))
      void actions.refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Show when={row()}>
      {(rho) => (
        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.general.section.rho")}</h3>
          <SettingsList>
            <SettingsRow
              title={language.t("settings.rho.title")}
              description={
                <Show when={failed()} fallback={language.t("settings.rho.description")}>
                  {(reason) => <span role="alert">{language.t("settings.rho.failed", { reason: reason() })}</span>}
                </Show>
              }
            >
              <div data-action="settings-rho-on-desktop">
                <Switch hideLabel checked={rho().on} disabled={busy()} onChange={(on) => void turn(on)}>
                  {language.t("settings.rho.title")}
                </Switch>
              </div>
            </SettingsRow>
          </SettingsList>
        </div>
      )}
    </Show>
  )
}
