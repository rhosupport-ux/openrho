import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { Glyph } from "../../kit"
import { IntroSlide } from "./shared"

export function PrivacySlide(props: { onNext: () => void }) {
  const language = useLanguage()
  const [state, setState] = createStore({ sent: false })

  return (
    <IntroSlide title={language.t("openrho.first.privacy.title")} onNext={props.onNext}>
      <button
        type="button"
        class="first-privacy-scene"
        classList={{ "first-sent": state.sent }}
        aria-label={language.t("openrho.first.privacy.send")}
        onClick={() => setState("sent", (value) => !value)}
      >
        <span class="first-laptop" aria-hidden="true">
          <span class="first-laptop-screen">
            <span class="first-laptop-side">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span class="first-laptop-talk">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span class="first-laptop-files">
              <Glyph name="folder" />
              <Glyph name="folder" />
              <Glyph name="folder" />
            </span>
          </span>
          <span class="first-laptop-base" />
        </span>
        <svg class="first-message-path" viewBox="0 0 120 90" aria-hidden="true">
          <path d="M6 84C10 30 50 8 100 14" />
        </svg>
        <span class="first-model-eye" aria-hidden="true">
          <Glyph name="eye" />
        </span>
        <em aria-hidden="true">
          <Glyph name="edit" small />
        </em>
      </button>
      <p class="first-caption first-caption-big">{language.t("openrho.first.privacy.body")}</p>
    </IntroSlide>
  )
}
