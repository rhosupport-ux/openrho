import { useTheme } from "@opencode/ui/theme/context"
import type { ModelSelection } from "@/providers/models/selection"
import { Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { RHOBEAR, useConnect } from "./account"
import { OpenRhoLockup } from "./brand"
import { PasteKey } from "./paste-key"
import "./openrho.css"

/**
 * A fresh install's new chat screen: how do you want to run it? Paste any provider's key, sign in with RHOBEAR, or
 * connect another way. None of the three needs the others, and nothing here needs a subscription.
 */
export function OpenRhoSignIn(props: {
  directory: string | undefined
  selection?: ModelSelection
  /** While a pasted key is being tried: the caller keeps this screen up until it has answered. */
  onBusy?: (busy: boolean) => void
  onDone: () => void
}) {
  const language = useLanguage()
  const theme = useTheme()
  const connect = useConnect()

  const open = (provider?: string) =>
    connect.open(provider, { directory: props.directory, selection: props.selection, onDone: props.onDone })

  return (
    <div data-component="openrho-sign-in" class="rb-app" data-theme={theme.mode() === "dark" ? "night" : "light"}>
      <div class="openrho-sign-in-card">
        <OpenRhoLockup />
        <h1 class="rb-title">{language.t("openrho.signIn.title")}</h1>
        <p class="rb-note">{language.t("openrho.signIn.body")}</p>
        <PasteKey
          class="rb-card rb-pad"
          directory={props.directory}
          onBusy={props.onBusy}
          onDone={(result) => {
            props.selection?.set(result.model, { recent: true })
            props.onDone()
          }}
        />
        <Show when={connect.failed()}>
          <p class="rb-note" role="alert">
            {language.t("openrho.signIn.failed")}
          </p>
        </Show>
        <div class="openrho-actions">
          <button type="button" class="rb-btn rb-wide" onClick={() => open(RHOBEAR)}>
            {language.t("openrho.signIn.action")}
          </button>
          <button type="button" class="rb-btn rb-wide" onClick={() => open()}>
            {language.t("openrho.signIn.other")}
          </button>
        </div>
        <p class="rb-note">{language.t("openrho.signIn.rhobear")}</p>
      </div>
    </div>
  )
}
