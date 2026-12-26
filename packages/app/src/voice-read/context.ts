import { createSimpleContext } from "@openrho/ui/context"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { useSettings } from "@/settings/model"
import { usePlatform } from "@/runtime/platform/platform"
import { useOwnServer } from "@/runtime/server/own-server"
import { createAudioPlayer } from "../../vendor/rhobear-design/parts/listen-bar/audio-player.js"
import { createReader, NO_SOUND, NO_SPEAKER, STOPPED, VOICE_STUCK } from "./reader"
import { withOwnVoice } from "./own-voice"

/** The window's one reader, so starting a reading anywhere stops the last. */
export const { use: useReader, provider: ReaderProvider } = createSimpleContext({
  name: "Reader",
  gate: false,
  init: () => {
    const platform = usePlatform()
    const language = useLanguage()
    const settings = useSettings()
    const server = useOwnServer()
    const desktop = platform.platform === "desktop" ? platform.voice : undefined
    const ear = platform.platform === "desktop" ? platform.ear : undefined

    if (!desktop) return { reader: undefined, voice: undefined }

    const voice = withOwnVoice(desktop, {
      mouth: settings.speech.mouth,
      speech: () => server()?.experimental.voice.speech,
    })

    return {
      reader: createReader(
        voice,
        (message, other) => {
          if (message === VOICE_STUCK) {
            showToast({ title: language.t("openrho.voice.read.stuck") })

            return
          }

          const own = settings.speech.mouth()

          // Whatever a maker says, the voice on this computer still reads.
          // A computer that plays nothing is not helped by another voice.
          const next = own && message !== NO_SPEAKER ? { output: "local" as const, use: other?.use } : other

          showToast({
            title:
              message === NO_SOUND
                ? language.t("voice.read.silent")
                : message === STOPPED
                  ? language.t("voice.read.stopped")
                  : message === NO_SPEAKER
                    ? language.t("voice.read.speaker")
                    : message,
            description: next
              ? undefined
              : language.t(message === NO_SPEAKER ? "voice.read.speaker.fix" : "voice.read.other"),
            actions: next && [
              {
                label: language.t(next.output === "local" ? "openrho.voice.instead" : "voice.read.useRhobear"),
                onClick() {
                  settings.speech.setMouth(undefined)

                  if (next.use) return next.use()
                  void desktop.choose({ output: "local" })
                },
              },
            ],
          })
        },
        createAudioPlayer,
        settings.speech.rate,
        undefined, // the reader's own clocks
        // The ear stays closed while this reading sounds, which lasts past the end of the voice's making.
        (key) => void ear?.setReading(!!key).catch(() => undefined),
      ),
      voice,
    }
  },
})
