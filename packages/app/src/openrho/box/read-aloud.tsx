import { arrived } from "@/openrho/arrived"
import { createResource, For, Show } from "solid-js"
import { Icon } from "@openrho/ui/icon"
import { IconButton } from "@openrho/ui/icon-button"
import { Menu } from "@openrho/ui/menu"
import { usePlatform } from "@/runtime/platform/platform"
import { ensureVoiceOn } from "@/runtime/platform/voice"
import { voiceID } from "@/voice-read/choice"
import { useSessionReader } from "@/voice-read/session"
import { useT } from "../use-t"

/** In the box while this chat's answers are read by themselves: one press ends it. */
export function ReadAloudButton() {
  const t = useT()
  const reading = useSessionReader()

  return (
    <Show when={reading.available() && reading.enabled()}>
      <IconButton
        data-action="chat-read-aloud"
        type="button"
        variant="ghost-muted"
        icon={<Icon name="outline-audio" />}
        aria-label={t("openrho.voice.read.stop")}
        title={t("openrho.voice.read.stop")}
        onClick={() => {
          reading.setRead(false)
          reading.silence()
        }}
      />
    </Show>
  )
}

/** In the box's + menu: reading this chat's answers aloud, and with which voice. */
export function ReadAloudItems() {
  const t = useT()
  const platform = usePlatform()
  const reading = useSessionReader()
  const voice = platform.platform === "desktop" ? platform.voice : undefined
  const [state] = createResource(async () => (await voice?.state())?.state)
  const choice = () => reading.preference()?.voice

  return (
    <Show when={reading.available()}>
      <Menu.Item
        onSelect={() => {
          if (reading.enabled()) {
            reading.setRead(false)
            reading.silence()

            return
          }

          ensureVoiceOn(voice)
          reading.setRead(true)
        }}
      >
        {t(reading.enabled() ? "openrho.voice.read.stop" : "openrho.voice.read.start")}
      </Menu.Item>
      <Menu.Sub gutter={4} overflowPadding={16} overlap>
        <Menu.SubTrigger>{t("openrho.voice.choose")}</Menu.SubTrigger>
        <Menu.Portal>
          <Menu.SubContent class="min-w-[200px]" aria-label={t("openrho.voice.choose")}>
            <Menu.Item onSelect={() => reading.setVoice(undefined)}>
              <span class="flex-1">{t("openrho.voice.agent")}</span>
              <Show when={!choice()}>
                <Icon name="check" size="small" />
              </Show>
            </Menu.Item>
            <Menu.Separator />
            <For each={arrived(state)?.voices ?? []}>
              {(item) => (
                <Menu.Item onSelect={() => reading.setVoice({ engine: "pocket", name: item.id })}>
                  <span class="flex-1">{item.label}</span>
                  <Show when={choice() && voiceID(choice()!) === item.id}>
                    <Icon name="check" size="small" />
                  </Show>
                </Menu.Item>
              )}
            </For>
          </Menu.SubContent>
        </Menu.Portal>
      </Menu.Sub>
    </Show>
  )
}
