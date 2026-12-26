import { createResource, Show } from "solid-js"
import { Button, Section } from "@/openrho/kit"
import { goTo } from "@/openrho/go"
import { useT } from "@/openrho/use-t"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { minutesLeft, PLAN_MINUTES } from "./model"

/** What is left today of the hour of voice a plan brings; without one, what a plan would bring. */
export function Plan() {
  const t = useT()
  const sdk = useServerSDK()
  const [credit] = createResource(() => sdk.api.experimental.rhobear.credit().catch(() => undefined))

  return (
    <Section label={t("openrho.voice.plan")}>
      <div class="or-card">
        <Show
          when={credit.latest?.voice}
          fallback={
            <div class="or-row or-nowrap">
              <p class="rb-grow">{t("openrho.voice.plan.none")}</p>
              <Button small onClick={() => goTo("plans")}>
                {t("openrho.voice.plan.see")}
              </Button>
            </div>
          }
        >
          {(voice) => <VoiceMeter seconds={voice().seconds} resetsAt={voice().resetsAt} />}
        </Show>
      </div>
    </Section>
  )
}

export function VoiceMeter(props: { seconds: number; resetsAt: string }) {
  const t = useT()
  const language = useLanguage()
  const left = () => Math.min(PLAN_MINUTES, minutesLeft(props.seconds))

  const time = () =>
    new Date(props.resetsAt).toLocaleTimeString(language.intl(), { hour: "numeric", minute: "2-digit" })

  return (
    <div class="or-voice-meter">
      <b>{t("openrho.voice.plan.left", { left: left(), all: PLAN_MINUTES })}</b>
      <div class="or-voice-bar">
        <i style={{ width: `${(left() / PLAN_MINUTES) * 100}%` }} />
      </div>
      <small>{t("openrho.voice.plan.resets", { time: time() })}</small>
    </div>
  )
}
