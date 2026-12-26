import { For } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import key from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-keys.svg"
import machines from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import { ChoiceRow, IntroSlide } from "./shared"

const CHOICES = [
  { id: "ours", claw: true, title: "openrho.first.models.ours", body: "openrho.first.models.oursBody" },
  { id: "key", icon: key, title: "openrho.first.models.key", body: "openrho.first.models.keyBody" },
  { id: "free", icon: machines, title: "openrho.first.models.free", body: "openrho.first.models.freeBody" },
] as const

export function ModelsSlide(props: { onNext: () => void }) {
  const language = useLanguage()
  const [state, setState] = createStore<{ picked: "ours" | "key" | "free" }>({ picked: "ours" })

  return (
    <IntroSlide
      title={language.t("openrho.first.models.title")}
      lead={language.t("openrho.first.models.body")}
      onNext={props.onNext}
    >
      <div class="first-rows">
        <For each={CHOICES}>
          {(choice) => (
            <ChoiceRow
              icon={"icon" in choice ? choice.icon : undefined}
              claw={"claw" in choice}
              title={language.t(choice.title)}
              body={language.t(choice.body)}
              pressed={state.picked === choice.id}
              onClick={() => setState("picked", choice.id)}
            />
          )}
        </For>
      </div>
    </IntroSlide>
  )
}
