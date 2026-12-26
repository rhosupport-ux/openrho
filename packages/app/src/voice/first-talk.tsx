import { createSignal, onMount, Show } from "solid-js"
import { ClawMark } from "@/openrho/brand"
import { Button, Glyph, Sheet } from "@/openrho/kit"
import { money } from "@/openrho/panel-model"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import type { ServerApi } from "@/runtime/server/api"
import type { DictationState } from "@/runtime/platform/dictation"
import type { VoiceSettingsState } from "@/runtime/platform/voice"
import { useOwnServer } from "@/runtime/server/own-server"
import { useSettings } from "@/settings/model"
import { Pick, ThisComputer } from "@/settings/voice/pick"
import { VoiceMeter } from "@/settings/voice/plan"
import { Sign } from "@/settings/voice/signs"
import { useEars } from "@/dictation/ears"
import { setFirst } from "./live"
import "@/settings/voice/voice.css"

type Credit = Awaited<ReturnType<ServerApi["experimental"]["rhobear"]["credit"]>> | undefined

/** Shown once, at the first press on the wave: what a live talk is, what it uses, and whose voice it starts with. */
export function FirstTalk(props: { begin: () => void; settings: () => void }) {
  const t = useT()
  const settings = useSettings()
  const platform = usePlatform()
  const ears = useEars()
  const server = useOwnServer()
  const desktop = platform.platform === "desktop" ? platform : undefined
  // Signals, not resources: the sheet stands at once, and nothing behind it waits for an answer.
  const [credit, setCredit] = createSignal<Credit>()
  const [now, setNow] = createSignal<{ hears?: DictationState; speaks?: VoiceSettingsState }>()

  const look = async () => {
    const [hears, speaks] = await Promise.all([
      desktop?.dictation?.state().catch(() => undefined),
      desktop?.voice?.state().catch(() => undefined),
    ])

    setNow({ hears, speaks: speaks?.state })
  }

  onMount(() => {
    void look()
    void server()
      ?.experimental.rhobear.credit()
      ?.then(
        (value) => setCredit(() => value),
        () => undefined,
      )
  })
  const [busy, setBusy] = createSignal(false)

  const left = () => {
    const value = credit()

    return value ? money(value.balanceUsd) : undefined
  }

  const own = () => !!settings.speech.ears() || !!settings.speech.mouth()
  const hosted = () => !!now()?.hears?.hostedReady && !!now()?.speaks?.hostedReady
  const rhobear = () => !own() && now()?.hears?.source === "rhobear" && now()?.speaks?.output === "rhobear"
  const here = () => !own() && now()?.hears?.source === "local" && now()?.speaks?.output === "local"

  const choose = async (source: "local" | "rhobear") => {
    setBusy(true)
    settings.speech.setMouth(undefined)
    await Promise.all([ears?.choose(source), desktop?.voice?.choose({ output: source })]).catch(() => undefined)
    await look()
    setBusy(false)
  }

  const close = () => setFirst(undefined)

  const start = () => {
    settings.speech.setExplained(true)
    const { begin } = props
    close()
    begin()
  }

  const change = () => {
    const { settings: open } = props
    close()
    open()
  }

  return (
    <div class="rb-app or-talk-first" data-component="openrho-first-talk">
      <Sheet label={t("openrho.talk.first")} onClose={close}>
        <Sign name="speaks" size={48} />
        <h2>{t("openrho.talk.first")}</h2>
        <p>{t("openrho.talk.first.text")}</p>
        <div class="or-talk-why">
          <Sign name="hears" size={32} />
          <span class="or-words">
            <b>{t("openrho.talk.first.uses")}</b>
            <small>{t("openrho.talk.first.uses.text")}</small>
          </span>
          <Sign name="turns" size={32} />
          <span class="or-words">
            <b>{t("openrho.talk.first.charge")}</b>
            <small>{t("openrho.talk.first.charge.text")}</small>
          </span>
        </div>
        <Show
          when={credit()?.voice}
          fallback={
            <div class="or-list" role="radiogroup" aria-label={t("openrho.talk.first.with")}>
              <Pick
                icon={<ThisComputer />}
                title={t("openrho.talk.first.free")}
                detail={t("openrho.talk.first.free.text")}
                on={here()}
                disabled={busy()}
                onPick={() => void choose("local")}
              />
              <Pick
                icon={<ClawMark class="rb-ic" />}
                title={t("openrho.talk.first.rhobear")}
                detail={
                  left() === undefined
                    ? t("openrho.talk.first.rhobear.out")
                    : t("openrho.talk.first.rhobear.left", { amount: left()! })
                }
                on={rhobear()}
                disabled={busy() || !hosted()}
                onPick={() => void choose("rhobear")}
              />
              <Pick
                icon={
                  <span class="rb-ic or-voice-ic">
                    <Glyph name="key" />
                  </span>
                }
                title={t("openrho.talk.first.own")}
                detail={t("openrho.talk.first.own.text")}
                on={own()}
                onPick={() => own() || change()}
              />
            </div>
          }
        >
          {(voice) => (
            <div class="or-card">
              <VoiceMeter seconds={voice().seconds} resetsAt={voice().resetsAt} />
            </div>
          )}
        </Show>
        <div class="or-row or-talk-go">
          <Button onClick={change}>{t("openrho.talk.first.settings")}</Button>
          <Button kind="primary" busy={busy()} onClick={start}>
            {t("openrho.talk.first.start")}
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
