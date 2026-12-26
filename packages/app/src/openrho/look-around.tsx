import { useTheme } from "@openrho/ui/theme/context"
import { useLanguage } from "@/runtime/i18n/language"
import fox from "./first-minute/samples/fox.webp"

export function LookAround(props: { onStart: () => void }) {
  const language = useLanguage()
  const theme = useTheme()

  return (
    <div class="rb-app openrho-look" data-theme={theme.mode() === "dark" ? "night" : "light"}>
      <main data-scrollable>
        <p class="openrho-look-tag">{language.t("openrho.first.sample.tag")}</p>
        <p class="openrho-look-mine">{language.t("openrho.first.sample.fox")}</p>
        <p>{language.t("openrho.first.sample.answer")}</p>
        <img src={fox} alt={language.t("openrho.first.sample.fox")} />
        <p class="openrho-look-mine">{language.t("openrho.first.capabilities.searchAsk")}</p>
        <section class="openrho-look-answer">
          <p>{language.t("openrho.first.capabilities.searchAnswer")}</p>
          <div aria-hidden="true">
            <span>snapcart.app</span>
            <span>candlemath.com</span>
            <span>warmfable.com</span>
          </div>
        </section>
      </main>
      <footer>
        <button type="button" class="rb-btn rb-primary" onClick={props.onStart}>
          {language.t("openrho.first.sample.start")}
        </button>
      </footer>
    </div>
  )
}
