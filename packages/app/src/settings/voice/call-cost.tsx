import { createMemo, createResource, Show } from "solid-js"
import { money } from "@/openrho/panel-model"
import { useOwnServer } from "@/runtime/server/own-server"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"
import { minutesLeft, PLAN_MINUTES } from "@/settings/voice/model"
import { callCost } from "@/voice/cost"

/** What listening and speaking in a call draw on, as chosen now. It stands here, not on the call's own card. */
export function CallCost() {
  const t = useT()
  const settings = useSettings()
  const platform = usePlatform()
  const server = useOwnServer()
  const desktop = platform.platform === "desktop" ? platform : undefined

  const [paid] = createResource(async () => {
    const [hears, speaks, credit] = await Promise.all([
      desktop?.dictation?.state().catch(() => undefined),
      desktop?.voice?.state().catch(() => undefined),
      server()
        ?.experimental.rhobear.credit()
        ?.catch(() => undefined),
    ])

    return { hears: hears?.source, speaks: speaks?.state?.output, credit }
  })

  const line = createMemo(() => {
    const value = callCost({
      whole: !!settings.speech.whole(),
      ownEars: !!settings.speech.ears(),
      ownMouth: !!settings.speech.mouth(),
      ...paid.latest,
    })

    if (!value) return

    if (value.type === "own") return t("openrho.talk.cost.own")

    if (value.type === "here") return t("openrho.talk.cost.here")

    if (value.type === "hearing") return t("openrho.talk.cost.hearing")

    if (value.type === "credit") return t("openrho.talk.cost.credit", { amount: money(value.usd) ?? "" })

    return t("openrho.talk.cost.free", {
      left: Math.min(PLAN_MINUTES, minutesLeft(value.seconds)),
      all: PLAN_MINUTES,
    })
  })

  return (
    <Show when={line()}>
      {(text) => (
        <p class="rb-note" data-slot="talk-cost">
          {text()}
        </p>
      )}
    </Show>
  )
}
