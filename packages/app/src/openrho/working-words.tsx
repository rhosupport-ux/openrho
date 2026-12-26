import { Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import type { ToolWords } from "./working-now"

/** "6 s", "4 min 12 s", "1 h 5 min", in whole seconds that have passed. */
export function createDuration() {
  const language = useLanguage()

  const number = (value: number) => new Intl.NumberFormat(language.intl()).format(value)

  return (ms: number) => {
    const total = Math.max(0, Math.floor(ms / 1000))

    if (total < 60) return language.t("ui.message.duration.seconds", { count: number(total) })

    if (total < 3600)
      return language.t("ui.message.duration.minutesSeconds", {
        minutes: number(Math.floor(total / 60)),
        seconds: number(total % 60),
      })

    return language.t("ui.message.duration.hoursMinutes", {
      hours: number(Math.floor(total / 3600)),
      minutes: number(Math.floor(total / 60) % 60),
    })
  }
}

/**
 * "Reading knox.md" or "Used create page from Notion": what a tool does or did, its target standing out. "Did not run
 * rm" for a step that was refused, since it never ran.
 */
export function ToolSentence(props: { tense: "now" | "did" | "not"; words: ToolWords }) {
  const language = useLanguage()

  return (
    <Show
      when={props.words.target}
      fallback={language.t(`openrho.${props.tense}.${props.words.verb}.any`, {
        connector: props.words.connector ?? "",
      })}
    >
      {(target) =>
        language.rich(`openrho.${props.tense}.${props.words.verb}`, {
          target: props.words.verb === "note" ? target() : <b>{target()}</b>,
          connector: props.words.connector ? <b>{props.words.connector}</b> : <></>,
        })
      }
    </Show>
  )
}
