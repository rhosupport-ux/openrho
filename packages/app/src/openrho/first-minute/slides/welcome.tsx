import { useLanguage } from "@/runtime/i18n/language"
import { Pool } from "../../pool"

export function WelcomeSlide(props: { onShow: () => void; onSkip: () => void }) {
  const language = useLanguage()

  return (
    <main class="first-welcome">
      <Pool y={0.35} />
      <section class="first-welcome-copy">
        <h1 tabindex={-1}>{language.t("openrho.first.welcome.title")}</h1>
        <p>{language.t("openrho.first.welcome.want")}</p>
        <p>{language.t("openrho.first.welcome.work")}</p>
        <button type="button" class="first-main rb-metal" onClick={props.onShow}>
          {language.t("openrho.first.welcome.show")}
        </button>
        <button type="button" class="first-link" onClick={props.onSkip}>
          {language.t("openrho.first.skip")}
        </button>
      </section>
    </main>
  )
}
