import { useDialog } from "@opencode/ui/context/dialog"
import { useTheme } from "@opencode/ui/theme/context"
import type { ModelSelection } from "@/providers/models/selection"
import { createSignal, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { signInDialog } from "./first-run"
import mark from "../../vendor/rhobear-design/marks/rhobear-claw-key.png"
import "./openrho.css"

/** The RHOBEAR integration: its sign-in methods (Apple, Google, GitHub, an emailed link, phone approval) live in core. */
const RHOBEAR = "rhobear"

/**
 * A fresh install's new chat screen: sign in to RHOBEAR, then the account's own catalog gives the default model.
 * The methods are the RHOBEAR integration's, shown by OpenCode's connect dialog opened at RHOBEAR.
 */
export function OpenRhoSignIn(props: { directory: string | undefined; selection?: ModelSelection; onDone: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()
  const theme = useTheme()
  const [failed, setFailed] = createSignal(false)

  // The controller is a plain store (no context), so it can be made here, as OpenCode's own unpaid and free-limit
  // panels do after the same lazy import.
  const open = (provider?: string) => {
    const view = signInDialog(provider, props.directory)
    setFailed(false)
    void import("@/providers/connect/dialog")
      .then(({ DialogConnectProvider, useProviderConnectController }) => {
        const controller = useProviderConnectController()
        controller.select(view.provider)
        void dialog.show(() => (
          <DialogConnectProvider
            directory={props.directory}
            defaultLocation={view.defaultLocation}
            controller={controller}
            standalone={view.standalone}
            selection={props.selection}
            onDone={props.onDone}
          />
        ))
      })
      .catch((error) => {
        console.error("OpenRho sign-in: the connect dialog did not open", error)
        setFailed(true)
      })
  }

  return (
    <div data-component="openrho-sign-in" class="rb-app" data-theme={theme.mode() === "dark" ? "night" : "light"}>
      <div class="openrho-sign-in-card">
        <div class="openrho-lockup">
          <img src={mark} alt="" />
          <span class="rb-wordmark">{language.t("openrho.name")}</span>
        </div>
        <h1 class="rb-title">{language.t("openrho.signIn.title")}</h1>
        <p class="rb-note">{language.t("openrho.signIn.body")}</p>
        <Show when={failed()}>
          <p class="rb-note" role="alert">{language.t("openrho.signIn.failed")}</p>
        </Show>
        <div class="openrho-actions">
          <button type="button" class="rb-btn rb-primary rb-wide" onClick={() => open(RHOBEAR)}>
            {language.t("openrho.signIn.action")}
          </button>
          <button type="button" class="rb-btn rb-plain" onClick={() => open()}>
            {language.t("openrho.signIn.other")}
          </button>
        </div>
      </div>
    </div>
  )
}
