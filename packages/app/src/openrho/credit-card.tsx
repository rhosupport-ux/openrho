import { useDialog } from "@openrho/ui/context/dialog"
import { Show } from "solid-js"
import { SessionErrorCard, setSessionErrorCard, type SessionErrorProps } from "@openrho/session-ui/message-part"
import { SessionRetryCard, setSessionRetryCard, type SessionRetryProps } from "@openrho/session-ui/session-retry"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useOpenRhoFrame } from "./frame"
import { DialogPasteKey } from "./paste-key"
import { useBuy } from "./buy"
import { OpenRhoErrorNotice } from "./errors/notice"
import { creditCard, PLANS_URL } from "./model"
import key from "../../vendor/rhobear-design/parts/place-signs/rb-sign-keys.svg"

/**
 * Out of credit (builds-2-2): the amber card, what happened, what to do, Add credit and See plans. Any other error,
 * or outside OpenRho's frame, keeps upstream's card.
 */
export function OpenRhoErrorCard(props: SessionErrorProps) {
  const openrho = useOpenRhoFrame()

  // session-ui also draws these cards where the app's providers are not available.
  return (
    <Show when={openrho()} fallback={<SessionErrorCard {...props} />}>
      <Show
        when={creditCard(openrho(), props.message)}
        fallback={
          <OpenRhoErrorNotice
            cause={props.cause ?? props.message}
            provider={props.provider}
            at={props.at}
            onRetry={props.onRetry}
            onGoOn={props.onGoOn}
            onChooseModel={props.onChooseModel}
          />
        }
      >
        <CreditCard />
      </Show>
    </Show>
  )
}

function OpenRhoRetryCard(props: SessionRetryProps) {
  const openrho = useOpenRhoFrame()

  const current = () => {
    if (!openrho() || props.status.type !== "retry" || !props.cause) return

    return { status: props.status, cause: props.cause }
  }

  return (
    <Show when={current()} fallback={<SessionRetryCard {...props} />}>
      {(current) => (
        <OpenRhoErrorNotice
          cause={current().cause}
          provider={props.provider}
          at={props.at}
          retry={{ attempt: current().status.attempt, next: current().status.next }}
          onStop={props.onStop}
        />
      )}
    </Show>
  )
}

function CreditCard() {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const buy = useBuy()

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
        <button type="button" class="rb-btn rb-small rb-primary" onClick={() => buy()}>
          {language.t("openrho.meter.add")}
        </button>
        <button type="button" class="rb-btn rb-small" onClick={() => platform.openExternal(PLANS_URL)}>
          {language.t("openrho.credit.plans")}
        </button>
        <button type="button" class="rb-btn rb-small" onClick={() => void dialog.show(() => <DialogPasteKey />)}>
          {language.t("openrho.key.title")}
        </button>
      </div>
    </section>
  )
}

setSessionErrorCard(OpenRhoErrorCard)

setSessionRetryCard(OpenRhoRetryCard)
