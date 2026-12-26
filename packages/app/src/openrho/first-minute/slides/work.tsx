import { For } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import design from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-design.svg"
import forge from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-shape.svg"
import games from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-games.svg"
import shell from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"
import business from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-market.svg"
import creator from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-creator.svg"
import student from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-student.svg"
import teacher from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-teacher.svg"
import type { Role } from "../model"
import { IntroSlide } from "./shared"

const CARDS: readonly { role: Role; icon: string }[] = [
  { role: "student", icon: student },
  { role: "developer", icon: shell },
  { role: "business_owner", icon: business },
  { role: "creator", icon: creator },
  { role: "educator", icon: teacher },
  { role: "maker", icon: forge },
  { role: "designer", icon: design },
  { role: "game_maker", icon: games },
]

export function WorkSlide(props: {
  role?: Role | null
  /** Their own words, where no card fits. */
  other: string
  onRole: (role: Role) => void
  onOther: (words: string) => void
  onNext: () => void
}) {
  const language = useLanguage()

  return (
    <IntroSlide
      title={language.t("openrho.first.work.title")}
      lead={language.t("openrho.first.work.optional")}
      onNext={props.onNext}
      class="first-work"
    >
      <div class="first-roles" role="group" aria-label={language.t("openrho.first.work.title")}>
        <For each={CARDS}>
          {(card) => (
            <button
              type="button"
              class="first-role"
              aria-pressed={props.role === card.role}
              onClick={() => props.onRole(card.role)}
            >
              <img src={card.icon} alt="" />
              <b>{language.t(`openrho.first.role.${card.role}`)}</b>
            </button>
          )}
        </For>
      </div>
      <label class="first-mail first-other">
        <span>{language.t("openrho.first.role.other")}</span>
        <input
          maxlength={80}
          autocomplete="off"
          placeholder={language.t("openrho.first.work.other")}
          value={props.other}
          onInput={(event) => props.onOther(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.isComposing) props.onNext()
          }}
        />
      </label>
      <p class="first-caption first-work-note">{language.t("openrho.first.work.notice")}</p>
    </IntroSlide>
  )
}
