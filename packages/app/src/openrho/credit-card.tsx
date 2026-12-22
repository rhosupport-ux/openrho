import { useDialog } from "@opencode/ui/context/dialog"
import { Show } from "solid-js"
import { SessionErrorCard, setSessionErrorCard } from "@opencode/session-ui/message-part"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useOpenRhoFrame } from "./frame"
import { DialogPasteKey } from "./paste-key"
import { useCommand } from "@/shell/commands/command"
import { HANDOFF_COMMAND, HANDOFF_LABEL } from "./handoff"
import { API_URL, creditCard, PLANS_URL } from "./model"
import key from "../../vendor/rhobear-design/icons/key.png"

/**
 * Out of credit (builds-2-2): the amber card, what happened, what to do, Add credit and See plans. Any other error,
 * or outside OpenRho's frame, keeps OpenCode's card.
 */
export function OpenRhoErrorCard(props: { message: string }) {
  const openrho = useOpenRhoFrame()

  // Only the amber card reads the app's contexts: session-ui also draws this card where they are not provided.
  return (
    <Show when={creditCard(openrho(), props.message)} fallback={<SessionErrorCard message={props.message} />}>
      <CreditCard />
    </Show>
  )
}

function CreditCard() {
  const language = useLanguage()
  const platform = usePlatform()
  const command = useCommand()
  const dialog = useDialog()

  return (
    <section class="rb-out rb-chat-credit" data-component="openrho-credit">
      <div class="rb-row">
        <img src={key} alt="" class="rb-ic" />
        <div>
          <strong>{language.t("openrho.credit.title")}</strong>
          <p>{language.t("openrho.credit.body")}</p>
        </div>
      </div>
      <div class="rb-chat-actions">
        <button type="button" class="rb-btn rb-small rb-primary" onClick={() => platform.openExternal(API_URL)}>
          {language.t("openrho.meter.add")}
        </button>
        <button type="button" class="rb-btn rb-small" onClick={() => platform.openExternal(PLANS_URL)}>
          {language.t("openrho.credit.plans")}
        </button>
        <button type="button" class="rb-btn rb-small" onClick={() => void dialog.show(() => <DialogPasteKey />)}>
          {language.t("openrho.key.title")}
        </button>
        <button type="button" class="rb-btn rb-small" onClick={() => command.trigger(HANDOFF_COMMAND)}>
          {HANDOFF_LABEL}
        </button>
      </div>
    </section>
  )
}

setSessionErrorCard(OpenRhoErrorCard)
