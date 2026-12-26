import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useOwnServer } from "@/runtime/server/own-server"
import { formatServerError } from "@/runtime/server/errors"
import { useSettings } from "@/settings/model"
import { withOwnEars } from "./own-ears"

/** What listens in this window: the desktop's dictation, or the maker chosen in Settings, Voice. */
export function useEars() {
  const platform = usePlatform()
  const settings = useSettings()
  const language = useLanguage()
  const server = useOwnServer()

  if (platform.platform !== "desktop" || !platform.dictation) return

  return withOwnEars(platform.dictation, {
    ears: settings.speech.ears,
    write: () => server()?.experimental.voice.transcription,
    failed: (error) => formatServerError(error, language.t),
    leave: () => settings.speech.setEars(undefined),
  })
}
