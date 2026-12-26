import { Show, useContext } from "solid-js"
import { Button } from "@/openrho/kit"
import { ON_THIS_COMPUTER } from "@/openrho/local-providers"
import { useT } from "@/openrho/use-t"
import { useModels } from "@/providers/models/models"
import { useSettings } from "@/settings/model"
import { VoiceContext } from "@/voice/context"
import { houseLine } from "@/voice/restart"

/** At the row just saved, while a call runs that would only take it up when started anew. */
export function RestartFlag() {
  const t = useT()
  const settings = useSettings()
  const models = useModels()
  // A window of its own has no call, and so no flag.
  const voice = useContext(VoiceContext)

  const line = () =>
    voice?.changed(
      houseLine(models.list(), { chosen: settings.call.brain(), local: (id) => ON_THIS_COMPUTER.has(id) }),
    )

  return (
    <Show when={line()}>
      {(next) => (
        <div class="rb-notice rb-amber" role="status">
          <span class="rb-grow">{t("openrho.voice.restart.saved")}</span>
          <Button small onClick={() => voice?.restart(next())}>
            {t("openrho.voice.restart")}
          </Button>
        </div>
      )}
    </Show>
  )
}
