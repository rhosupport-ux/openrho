import { onCleanup, onMount, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { mount } from "../../../../vendor/rhobear-design/parts/success-moment/success-moment.js"
import "../../../../vendor/rhobear-design/motion/motion.css"
import "../../../../vendor/rhobear-design/parts/success-moment/success-moment.css"
import { firstTime } from "../../moment"
import { CenterSlide } from "./shared"

export function ReadySlide(props: { model?: string; picked: readonly string[]; onDone: () => void }) {
  const language = useLanguage()
  let place!: HTMLDivElement
  let moment: ReturnType<typeof mount> | undefined

  onMount(() => {
    if (!props.model) return
    moment = mount(place, {
      name: props.model,
      steps: 2,
      words: {
        forming: language.t("openrho.first.ready.title"),
        done: language.t("openrho.first.ready.title"),
        failed: language.t("openrho.moment.failed"),
      },
      onDone: props.onDone,
    })
    moment.start()
    moment.step(1)
    moment.step(2)
    moment.succeed({ size: firstTime("provider") ? "big" : "small", proof: props.model })
  })
  onCleanup(() => moment?.destroy())

  return (
    <Show
      when={props.model}
      fallback={
        <CenterSlide title={language.t("openrho.first.ready.title")}>
          <Show when={props.picked.length}>
            <p class="first-lead">{language.t("openrho.first.ready.summary", { items: props.picked.join(", ") })}</p>
          </Show>
          <button type="button" class="first-main rb-metal" onClick={props.onDone}>
            {language.t("openrho.pair.ok")}
          </button>
        </CenterSlide>
      }
    >
      <main class="first-step first-ready">
        <div ref={place} />
        <Show when={props.picked.length}>
          <p class="first-caption">{language.t("openrho.first.ready.summary", { items: props.picked.join(", ") })}</p>
        </Show>
      </main>
    </Show>
  )
}
