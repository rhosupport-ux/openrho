import { createResource, For, Show, type JSX } from "solid-js"
import { SignInButton } from "@/openrho/account"
import { Glyph, Tabs, Toggle } from "@/openrho/kit"
import { Logo } from "@/openrho/logo"
import type { T } from "@/openrho/use-t"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { ensureVoiceOn, type VoicePlatform, type VoiceSettingsState } from "@/runtime/platform/voice"
import { useSettings } from "@/settings/model"
import { OwnMouth, type Maker } from "./own-makers"
import { readHostedVoices, type HostedVoices } from "./model"
import { VoiceFace } from "./faces"
import { ThisComputer } from "./pick"
import { SAMPLES, type Samples } from "./samples"
import { YourVoice } from "./your-voice"

const PREMIUM = "rhobear-tts-premium"

const RATES = ["1", "1.25", "1.5", "2"] as const

const capital = (name: string) => `${name[0]?.toUpperCase() ?? ""}${name.slice(1)}`

/** What stands under the sign: who speaks now. */
export function voiceName(state: VoiceSettingsState, t: T) {
  if (state.output === "off") return t("openrho.voice.off")

  if (state.output === "provider") return state.providers.find((row) => row.id === state.provider?.id)?.label

  if (state.output === "rhobear" && state.hosted)
    return state.hosted.voice.startsWith("clone:") ? t("openrho.voice.yours.chosen") : capital(state.hosted.voice)

  return state.voices.find((row) => row.id === state.voice)?.label
}

/** Which voice speaks and how fast. Every sample is a recording: listening to it is free. */
export function SpeaksPanel(props: {
  state?: VoiceSettingsState
  samples: Samples
  makers: readonly Maker[]
  choose: (change: Parameters<VoicePlatform["choose"]>[0]) => void
}) {
  const t = useT()
  const settings = useSettings()
  const platform = usePlatform()
  const read = (model?: string) => readHostedVoices(platform.fetch ?? fetch, model).catch(() => undefined)
  const [premium] = createResource(() => read(PREMIUM))
  const [standard] = createResource(() => read())
  /** The desktop's own choice, which counts while no maker is chosen. */
  const on = (output: VoiceSettingsState["output"]) => !settings.speech.mouth() && props.state?.output === output

  const choose = (change: Parameters<VoicePlatform["choose"]>[0]) => {
    settings.speech.setMouth(undefined)
    props.choose(change)
  }

  const own = () => props.state?.providers.find((row) => row.id === props.state?.provider?.id)

  const free = () => {
    const status = props.state?.status

    if (status?.state === "unavailable" || status?.state === "error") return status.reason

    if (status?.state === "downloading")
      return t("openrho.voice.speaks.here.loading", { percent: Math.floor((status.done / status.total) * 100) })

    if (status?.state === "needs_download")
      return t("openrho.voice.speaks.here.download", { size: Math.round(status.bytes / 1e6) })

    return t("openrho.voice.speaks.here.detail")
  }

  const paid = (words: string, list: HostedVoices | undefined) =>
    [t(words), list?.price && t("openrho.voice.speaks.price", { price: list.price })].filter(Boolean).join(" · ")

  const signIn = () => (
    <Show when={props.state && !props.state.hostedReady}>
      <SignInButton />
    </Show>
  )

  return (
    <>
      <p class="rb-note">{t("openrho.voice.speaks.what")}</p>
      <div class="or-list">
        <Voices icon={<ThisComputer />} title={t("openrho.voice.speaks.here")} detail={free()}>
          <Chips
            group="local"
            samples={props.samples}
            voices={(props.state?.voices ?? []).map((row) => ({ id: row.id, name: row.label }))}
            on={(id) => on("local") && props.state?.voice === id}
            onPick={(voice) => choose({ output: "local", voice })}
          />
        </Voices>
        <Voices
          icon={<Logo name="RHOBEAR" />}
          title={t("openrho.voice.speaks.premium")}
          detail={paid("openrho.voice.speaks.premium.detail", premium.latest)}
          end={signIn()}
        >
          <Chips
            group="premium"
            samples={props.samples}
            voices={premium.latest?.voices ?? []}
            on={(id) =>
              on("rhobear") &&
              !!props.state?.hosted &&
              props.state.hosted.model === premium.latest?.model &&
              props.state.hosted?.voice === id
            }
            onPick={(voice) =>
              premium.latest &&
              props.state?.hostedReady &&
              choose({ output: "rhobear", hosted: { model: premium.latest.model, voice } })
            }
          />
        </Voices>
        <Voices
          icon={<Logo name="RHOBEAR" />}
          title={t("openrho.voice.speaks.standard")}
          detail={paid("openrho.voice.speaks.standard.detail", standard.latest)}
          end={signIn()}
        >
          <Chips
            group="standard"
            samples={props.samples}
            voices={standard.latest?.voices ?? []}
            on={(id) => on("rhobear") && !props.state?.hosted && props.state?.voice === id}
            onPick={(voice) => props.state?.hostedReady && choose({ output: "rhobear", voice })}
          />
        </Voices>
        <YourVoice state={props.state} samples={props.samples} choose={choose} />
        <Show when={on("provider") && own()}>
          {(maker) => (
            <Voices
              icon={<Logo name={maker().label} />}
              title={maker().label}
              detail={t("openrho.voice.own")}
              end={<Glyph name="check" small />}
            />
          )}
        </Show>
        <For each={props.makers.filter((maker) => maker.ready && maker.speaks)}>
          {(maker) => <OwnMouth maker={maker} samples={props.samples} />}
        </For>
      </div>
      <div class="or-list">
        <div class="rb-li">
          <span class="rb-grow or-words">
            <b>{t("openrho.voice.speaks.rate")}</b>
          </span>
          <Tabs
            label={t("openrho.voice.speaks.rate")}
            value={RATES.find((rate) => Number(rate) === settings.speech.rate()) ?? "1"}
            options={RATES.map((value) => ({ value, label: `${value}x` }))}
            onChange={(value) => settings.speech.setRate(Number(value))}
          />
        </div>
        <div class="rb-li">
          <span class="rb-grow or-words">
            <b>{t("openrho.voice.speaks.listen")}</b>
            <small>{t("openrho.voice.speaks.listen.detail")}</small>
          </span>
          <Toggle
            label={t("openrho.voice.speaks.listen")}
            on={!!props.state && props.state.output !== "off"}
            disabled={!props.state}
            onChange={(on) => props.choose({ output: on ? "local" : "off" })}
          />
        </div>
        <ReadAloud />
        <div class="rb-li">
          <span class="rb-grow or-words">
            <b>{t("openrho.talk.captions")}</b>
            <small>{t("openrho.voice.captions.detail")}</small>
          </span>
          <Toggle label={t("openrho.talk.captions")} on={settings.call.captions()} onChange={settings.call.setCaptions} />
        </div>
      </div>
      <p class="rb-note">
        {t("openrho.voice.speaks.note")} {props.state?.credit}
      </p>
    </>
  )
}

/** Every answer read by itself, in the chat that is open. */
function ReadAloud() {
  const t = useT()
  const settings = useSettings()
  const platform = usePlatform()

  return (
    <>
      <div class="rb-li">
        <span class="rb-grow or-words">
          <b>{t("openrho.voice.aloud")}</b>
          <small>{t("openrho.voice.aloud.detail")}</small>
        </span>
        <Toggle
          label={t("openrho.voice.aloud")}
          on={settings.voice.readAloud()}
          onChange={(on) => {
            if (on && platform.platform === "desktop") ensureVoiceOn(platform.voice)
            settings.voice.setReadAloud(on)
          }}
        />
      </div>
      <Show when={settings.voice.readAloud()}>
        <div class="rb-li">
          <span class="rb-grow or-words">
            <b>{t("openrho.voice.aloud.working")}</b>
            <small>{t("openrho.voice.aloud.working.detail")}</small>
          </span>
          <Toggle
            label={t("openrho.voice.aloud.working")}
            on={settings.voice.working()}
            onChange={settings.voice.setWorking}
          />
        </div>
      </Show>
      <div class="rb-li">
        <span class="rb-grow or-words">
          <b>{t("openrho.voice.other")}</b>
          <small>{t("openrho.voice.other.detail")}</small>
        </span>
        <Toggle
          label={t("openrho.voice.other")}
          on={settings.voice.otherChats()}
          onChange={settings.voice.setOtherChats}
        />
      </div>
    </>
  )
}

function Voices(props: {
  icon: JSX.Element
  title: string
  detail: string
  end?: JSX.Element
  children?: JSX.Element
}) {
  return (
    <div class="or-voice-maker">
      <div class="or-voice-who">
        {props.icon}
        <span class="rb-grow or-words">
          <b>{props.title}</b>
          <small>{props.detail}</small>
        </span>
        <span class="or-end">{props.end}</span>
      </div>
      {props.children}
    </div>
  )
}

function Chips(props: {
  group: string
  voices: readonly { id: string; name: string }[]
  samples: Samples
  on: (id: string) => boolean
  onPick: (id: string) => void
}) {
  const key = (id: string) => `${props.group}:${id}`

  return (
    <div class="or-voice-chips">
      <For each={props.voices}>
        {(voice) => (
          <button
            type="button"
            class="or-voice-chip"
            data-voice={key(voice.id)}
            aria-pressed={props.on(voice.id)}
            onClick={() => {
              if (props.samples.playing() === key(voice.id)) return props.samples.stop()

              if (!props.on(voice.id)) props.onPick(voice.id)
              props.samples.play(key(voice.id), voice.id)
            }}
          >
            <VoiceFace voice={voice.id} />
            <Show when={SAMPLES.get(voice.id)}>
              <Glyph name={props.samples.playing() === key(voice.id) ? "pause" : "play"} small />
            </Show>
            {voice.name}
          </button>
        )}
      </For>
    </div>
  )
}
