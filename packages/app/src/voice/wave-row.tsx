import { Show } from "solid-js"
import type { SessionInfo } from "@openrho/client/promise"
import { GoButton } from "@/openrho/box/go-button"
import { useT } from "@/openrho/use-t"
import { useTalk, VoiceComposer } from "./composer"
import { useVoice } from "./context"

/** The wave alone, above the card that stands where the message box was. */
export function WaveRow(props: { onTalk: () => void }) {
  const t = useT()

  return (
    <div class="flex justify-end pb-2" data-component="wave-row">
      <GoButton
        working
        words={false}
        attached={false}
        busy={false}
        disabled={false}
        sendLabel={t("openrho.box.talk")}
        stopLabel={t("openrho.box.talk")}
        onTalk={props.onTalk}
        onSend={props.onTalk}
        onStop={props.onTalk}
      />
    </div>
  )
}

/** While a card waits there is no message box: its wave, the shortcut and "Hey Rho" stay, and a live talk follows. */
export function TalkBesideCard(props: { session: SessionInfo | undefined }) {
  const talk = useTalk({ mode: () => "normal" })

  return (
    <VoiceComposer session={props.session}>
      <Show when={talk()}>{(start) => <WaveWhileQuiet onTalk={start()} />}</Show>
    </VoiceComposer>
  )
}

function WaveWhileQuiet(props: { onTalk: () => void }) {
  const voice = useVoice()

  // An open talk has its own card.
  return (
    <Show when={!voice.view().panelOpen}>
      <WaveRow onTalk={props.onTalk} />
    </Show>
  )
}
