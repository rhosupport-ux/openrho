import { createMemo, createResource, Show } from "solid-js"
import type { Agent } from "@openrho/schema/agent"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ensureVoiceOn } from "@/runtime/platform/voice"
import { useSettings } from "@/settings/model"
import { preferredVoice, voiceID } from "@/voice-read/choice"
import { useReader } from "@/voice-read/context"
import { faceOf, VoiceFace } from "@/settings/voice/faces"
import { voiceName } from "@/settings/voice/speaks"
import { useT } from "./use-t"
import { Button, Choose, Line, List, Section } from "./kit"

/** The person's app choice, kept apart from the voice the agent file requests. */
export function AgentVoiceChoice(props: { agent: { id: string; voice?: Agent.Voice } }) {
  const language = useLanguage()
  const t = useT()
  const platform = usePlatform()
  const settings = useSettings()
  const reader = useReader().reader
  const voice = platform.platform === "desktop" ? platform.voice : undefined
  const [resource] = createResource(async () => (await voice?.state())?.state)
  const loaded = () => resource.state === "ready" || resource.state === "refreshing"
  const catalog = () => (loaded() ? resource.latest : undefined)
  const own = () => settings.voice.agent(props.agent.id)
  const effective = () => preferredVoice({ appAgent: own(), fileAgent: props.agent.voice })

  const label = (choice: Agent.Voice) => {
    const id = voiceID(choice)

    return catalog()?.voices.find((item) => item.id === id)?.label ?? id
  }

  /** Who reads when neither the person nor the file names a voice for this agent. */
  const usual = () => {
    const mouth = settings.speech.mouth()
    const state = catalog()

    return mouth?.voice ?? mouth?.maker ?? (state && voiceName(state, t)) ?? ""
  }

  const missing = () => {
    const choice = effective()
    const current = catalog()

    if (!choice || !current || current.voices.some((item) => item.id === voiceID(choice))) return
    const fallback = current.voices.find((item) => item.id === current.voice)?.label ?? current.voice

    return language.t("openrho.agents.voice.missing", { name: label(choice), fallback })
  }

  const options = createMemo(() => {
    const file = props.agent.voice
    const selected = own()
    const known = catalog()?.voices ?? []

    return [
      {
        value: "",
        label: file
          ? language.t("openrho.agents.voice.file", { name: label(file) })
          : language.t("openrho.agents.voice.default", { name: usual() }),
      },
      ...known.map((item) => ({ value: item.id, label: item.label })),
      ...(selected && !known.some((item) => item.id === voiceID(selected))
        ? [{ value: voiceID(selected), label: label(selected) }]
        : []),
    ]
  })

  const detail = () =>
    missing() ??
    language.t(
      own()
        ? "openrho.agents.voice.yours"
        : props.agent.voice
          ? "openrho.agents.voice.fromFile"
          : "openrho.agents.voice.usesDefault",
    )

  const key = () => `agent-voice:${props.agent.id}`
  /** The voice that will really read for this agent, by its id alone: one that is missing here reads nothing. */
  const chosen = () => {
    if (missing()) return catalog()?.voice ?? ""

    return effective() ? voiceID(effective()!) : ""
  }

  return (
    <Show when={voice && reader}>
      <Section label={language.t("openrho.agents.voice")}>
        <List>
          <Line
            icon={faceOf(chosen()) ? <VoiceFace voice={chosen()} /> : undefined}
            title={language.t("openrho.agents.voice.readWith")}
            detail={detail()}
            end={
              <div class="or-row">
                <Choose
                  label={language.t("openrho.agents.voice.readWith")}
                  value={own() ? voiceID(own()!) : ""}
                  options={options()}
                  onChange={(value) =>
                    settings.voice.setAgent(props.agent.id, value ? { engine: "pocket", name: value } : undefined)
                  }
                />
                <Button
                  small
                  onClick={() => {
                    ensureVoiceOn(voice)
                    reader!.toggle(key(), language.t("settings.voice.sample"), effective())
                  }}
                >
                  {language.t(reader!.playing() === key() ? "ui.message.stopReading" : "openrho.agents.voice.listen")}
                </Button>
              </div>
            }
          />
        </List>
      </Section>
    </Show>
  )
}
