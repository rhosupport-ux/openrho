import { createResource, createSignal, For, Match, onCleanup, Show, Switch, type Component } from "solid-js"
import { InFolder } from "@/openrho/in-folder"
import { SignInButton } from "@/openrho/account"
import { Button, Line } from "@/openrho/kit"
import { useServerSDK } from "@/runtime/server/client"
import { AddMaker } from "./own-makers"
import { LocalAccount } from "@/openrho/shared"
import { useFolder } from "@/openrho/use-folder"
import { useT } from "@/openrho/use-t"
import { ON_THIS_COMPUTER } from "@/openrho/local-providers"
import { useModels } from "@/providers/models/models"
import { usePlatform } from "@/runtime/platform/platform"
import type { VoiceReply, VoiceSettingsState } from "@/runtime/platform/voice"
import { useSettings } from "@/settings/model"
import { pickCallBrain } from "@/voice/brain"
import { CallCost } from "./call-cost"
import { HearsPanel } from "./hears"
import { createSamples } from "./samples"
import { Plan } from "./plan"
import { Sign, type SignName } from "./signs"
import { SpeaksPanel, voiceName } from "./speaks"
import { ThinksPanel } from "./thinks"
import { TurnsPanel } from "./turns"
import { RhoOnDesktop } from "@/settings/notifications/rho-on-desktop"
import "@/settings/settings.css"
import "./voice.css"

const TABS = ["hears", "thinks", "speaks", "turns"] as const satisfies readonly SignName[]

/** Settings > Voice: who hears you, who thinks, who speaks and how a turn ends, for reading aloud and for a talk. */
export const SettingsVoice: Component = () => {
  const t = useT()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <h2 class="settings-tab-title">{t("settings.tab.voice")}</h2>
        </div>
      </div>
      <div class="settings-tab-body">
        <LocalAccount own>
          <InFolder>
            <VoicePage />
          </InFolder>
        </LocalAccount>
      </div>
    </>
  )
}

function VoicePage() {
  const t = useT()
  const platform = usePlatform()
  const settings = useSettings()
  const models = useModels()
  const folder = useFolder()
  const samples = createSamples(settings.speech.rate)
  const voice = platform.platform === "desktop" ? platform.voice : undefined
  const dictation = platform.platform === "desktop" ? platform.dictation : undefined
  const [tab, setTab] = createSignal<(typeof TABS)[number]>("hears")
  const [state, setState] = createSignal<VoiceSettingsState>()
  const [error, setError] = createSignal<string>()
  const sdk = useServerSDK()

  const [makers, makerActions] = createResource(() =>
    sdk.api.experimental.voice.makers().then(
      (answer) => answer.makers,
      () => undefined,
    ),
  )

  const makerName = (id: string) => makers.latest?.find((maker) => maker.id === id)?.name ?? id
  const [listening, listeningActions] = createResource(() => dictation?.state())

  const apply = async (reply: Promise<VoiceReply>) => {
    const value = await reply

    if (value.state) setState(value.state)
    setError(value.error)
  }

  if (voice) {
    void apply(voice.state())
    // The first download and the engine start report themselves here.
    const timer = setInterval(() => void voice.state().then((reply) => reply.state && setState(reply.state)), 1000)
    onCleanup(() => clearInterval(timer))
  }

  /** Whether RHOBEAR's voices are in use: never while one live model does it all. */
  const hosted = () =>
    !settings.speech.whole() &&
    (settings.speech.ears()?.maker === "rhobear" ||
      settings.speech.mouth()?.maker === "rhobear" ||
      (!settings.speech.mouth() && state()?.output === "rhobear") ||
      (!settings.speech.ears() && listening.latest?.source === "rhobear"))

  /** What is chosen, under each sign: the model first, then the voice. */
  const chosen = (name: (typeof TABS)[number]) => {
    const { whole, ears, mouth } = settings.speech

    if (whole() && name !== "turns") return whole()!.name

    if (name === "hears" && ears()) return `${makerName(ears()!.maker)} · ${ears()!.model}`

    if (name === "speaks" && mouth())
      return [mouth()!.model, mouth()!.voice].filter(Boolean).join(" · ") || makerName(mouth()!.maker)

    if (name === "hears")
      return listening.latest && (listening.latest.source === "rhobear" ? t("openrho.voice.rhobear") : "Parakeet")

    if (name === "speaks") {
      const current = state()
      const voice = current && voiceName(current, t)

      if (current?.output === "local") return ["Pocket", voice].filter(Boolean).join(" · ")

      if (current?.output === "rhobear")
        return [t(current.hosted ? "openrho.voice.speaks.premium" : "openrho.voice.speaks.standard"), voice]
          .filter(Boolean)
          .join(" · ")

      return voice
    }

    if (name === "turns")
      return settings.call.turns() === "pause" ? "Silero VAD" : t(`openrho.voice.turns.${settings.call.turns()}`)

    return pickCallBrain(models.list(), {
      chosen: settings.call.brain(),
      local: (id) => ON_THIS_COMPUTER.has(id),
    })?.model.name
  }

  return (
    <div class="or-voice">
      <div class="or-list">
        <Line
          title={t("openrho.voice.rhobear")}
          detail={t(hosted() ? "openrho.voice.on" : "openrho.voice.paid")}
          onOpen={() => setTab("speaks")}
          end={
            <Show when={state() && !state()!.hostedReady}>
              <SignInButton />
            </Show>
          }
        />
      </div>

      <div class="or-voice-tabs" role="tablist" aria-label={t("settings.tab.voice")}>
        <For each={TABS}>
          {(name) => (
            <button
              type="button"
              role="tab"
              data-tab={name}
              aria-selected={tab() === name}
              onClick={() => {
                samples.stop()
                setTab(name)
              }}
            >
              <Sign name={name} size={44} />
              <b>{t(`openrho.voice.${name}`)}</b>
              <small class="rb-ell">{chosen(name) ?? " "}</small>
            </button>
          )}
        </For>
      </div>

      <Show when={error()}>
        {(text) => (
          <div class="rb-notice rb-amber" role="alert">
            <span class="rb-grow">{text()}</span>
            <Button small onClick={() => setError(undefined)}>
              {t("openrho.voice.ok")}
            </Button>
          </div>
        )}
      </Show>

      <div class="or-voice-panel" role="tabpanel">
        <Switch>
          <Match when={tab() === "hears"}>
            <HearsPanel makers={makers.latest ?? []} state={listening.latest} onState={listeningActions.mutate} />
          </Match>
          <Match when={tab() === "thinks"}>
            <ThinksPanel directory={folder()} />
          </Match>
          <Match when={tab() === "speaks"}>
            <SpeaksPanel
              makers={makers.latest ?? []}
              state={state()}
              samples={samples}
              choose={(change) => voice && void apply(voice.choose(change))}
            />
          </Match>
          <Match when={tab() === "turns"}>
            <TurnsPanel />
          </Match>
        </Switch>
      </div>

      <CallCost />

      <Plan />

      {/* The owner looked for the small Rho under Voice too; the switch is the one in Notifications. */}
      <Show when={platform.platform === "desktop"}>
        <RhoOnDesktop />
      </Show>

      <Show when={makers.latest}>
        {(list) => <AddMaker makers={list()} onAdded={async () => void (await makerActions.refetch())} />}
      </Show>
    </div>
  )
}
