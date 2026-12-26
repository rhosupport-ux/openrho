import { createSignal, For, Show } from "solid-js"
import { SessionMessage } from "@openrho/schema/session-message"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { SignInButton } from "./account"
import { useBuy } from "./buy"
import {
  ANSWER_KEY,
  answered,
  canLet,
  needsCredit,
  needsSignIn,
  verdictText,
  ways,
  type ThisComputerChoice,
  type ThisComputerMade,
} from "./this-computer-made"
import "./this-computer-card.css"

/**
 * One small card under the step that asked `this_computer`: why the computer cannot carry the work, and what else there
 * is. A button only says the answer in the chat; it buys nothing and starts nothing.
 */
export function ThisComputerCard(props: { made: ThisComputerMade; onAnswer?: (text: string) => void }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const buy = useBuy()
  const [sent, setSent] = createSignal<string>()
  const [problem, setProblem] = createSignal(false)
  const open = () => !sent() && !answered(props.made, data.session.message.list(props.made.sessionID))

  const answer = (choice: ThisComputerChoice) => {
    const text = language.t(ANSWER_KEY[choice])

    if (!text || sent()) return
    setSent(text)
    setProblem(false)

    if (props.onAnswer) return props.onAnswer(text)

    void sdk.api.session.prompt({ sessionID: props.made.sessionID, id: SessionMessage.ID.create(), text }).catch(() => {
      setSent(undefined)
      setProblem(true)
    })
  }

  return (
    <section class="rb-card rb-pad" data-component="openrho-this-computer" data-verdict={props.made.verdict}>
      <div class="openrho-computer-heading">
        <svg class="openrho-computer-glyph" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
        </svg>
        <div class="rb-grow">
          <p class="openrho-computer-verdict">{verdictText(language.t, props.made)}</p>
          <For each={ways(language.t, props.made)}>{(line) => <p class="openrho-computer-way">{line}</p>}</For>
        </div>
      </div>
      <Show when={problem()}>
        <p class="rb-note" role="alert">
          {language.t("openrho.computer.failed")}
        </p>
      </Show>
      <Show when={sent()}>{(text) => <p class="rb-note">{text()}</p>}</Show>
      <Show when={open()}>
        <div class="rb-chat-actions">
          <Show when={canLet(props.made)}>
            <button type="button" class="rb-btn rb-small rb-primary" onClick={() => answer("let")}>
              {language.t("openrho.computer.let")}
            </button>
          </Show>
          <Show when={needsCredit(props.made)}>
            <button type="button" class="rb-btn rb-small rb-primary" onClick={() => buy()}>
              {language.t("openrho.meter.add")}
            </button>
          </Show>
          <Show when={needsSignIn(props.made)}>
            <SignInButton />
          </Show>
          <button type="button" class="rb-btn rb-small" onClick={() => answer("try")}>
            {language.t("openrho.computer.try")}
          </button>
          <button type="button" class="rb-btn rb-small" onClick={() => answer("leave")}>
            {language.t("openrho.computer.leave")}
          </button>
        </div>
      </Show>
    </section>
  )
}
