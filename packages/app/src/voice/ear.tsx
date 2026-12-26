import { createSimpleContext } from "@openrho/ui/context"
import { useNavigate } from "@solidjs/router"
import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js"
import { openMicrophone, type Capture } from "@/dictation/capture"
import { microphoneFailure, microphoneReason } from "@/dictation/microphone"
import "@/dictation/dictation.css"
import { useT } from "@/openrho/use-t"
import type { EarState } from "@/runtime/platform/ear"
import { usePlatform } from "@/runtime/platform/platform"
import { useCommand } from "@/shell/commands/command"
import { tabHref, useTabs } from "@/shell/tabs/tabs"
import { useSettings } from "@/settings/model"
import { talking } from "./live"
import { oneWindow } from "./one-window"

/** "Hey Rho" as the window sees it: the switch, the microphone, and the one talk it opens. */
export const { provider: EarProvider, use: useEar } = createSimpleContext({
  name: "Ear",
  gate: false,
  init: () => {
    const platform = usePlatform()
    const ear = platform.platform === "desktop" ? platform.ear : undefined
    // The settings window shows the state; only the window with the chat opens the microphone and the talk.
    const owner = !platform.settingsWindow
    const settings = useSettings()
    const command = useCommand()
    const tabs = useTabs()
    const navigate = useNavigate()

    const [state, setState] = createSignal<EarState>()
    const [failure, setFailure] = createSignal<string>()
    // Two windows feeding one ear would cut its sound to pieces: one listens, the next when that one closes.
    const [listener, setListener] = createSignal(false)

    if (ear && owner) onCleanup(oneWindow("openrho.ear", () => setListener(true)))
    // The person asked for it and the answer has not said it is off.
    let wanted = false
    let capture: Capture | undefined
    let opening = false
    let disposed = false
    let retry: ReturnType<typeof setInterval> | undefined

    const apply = (next: EarState) => {
      setState(next)

      // A start that failed puts the switch back, and says why.
      if (wanted && !next.enabled) {
        wanted = false
        settings.speech.setHeyRho(false)

        if (next.status.state === "error") setFailure(next.status.reason)
      }
    }

    // The name said aloud is Rho: the same call as the phone button, with the same hands.
    const openTalk = () => {
      if (!owner) return

      if (command.options.some((option) => option.id === "voice.call" && !option.disabled)) {
        void command.trigger("voice.call")

        return
      }

      // No chat is in front: the newest chat opens, and Rho is called once its box is there.
      const tab = tabs.store.findLast((item) => item.type === "session")

      if (!tab) return

      navigate(tabHref(tab))
      let tries = 0
      clearInterval(retry)
      retry = setInterval(() => {
        if (command.options.some((option) => option.id === "voice.call" && !option.disabled)) {
          clearInterval(retry)
          retry = undefined
          void command.trigger("voice.call")

          return
        }

        if (++tries >= 40) {
          clearInterval(retry)
          retry = undefined
        }
      }, 50)
    }

    const closeMicrophone = () => {
      capture?.stop()
      capture = undefined
    }

    const openMicrophoneNow = async () => {
      if (!owner || !ear || capture || opening) return
      opening = true

      try {
        const opened = await openMicrophone((samples) => void ear.hear(samples).catch(() => undefined))

        // The ear may have closed, or the window may have gone, while the microphone was opening.
        if (disposed || state()?.status.state !== "listening") {
          opened.stop()

          return
        }

        capture = opened
      } catch (error) {
        const reply = await ear
          .fail(microphoneFailure(error instanceof Error ? error : undefined))
          .catch(() => undefined)

        if (reply?.state) apply(reply.state)
      } finally {
        opening = false
      }
    }

    createEffect(
      on(
        () => [settings.speech.heyRho(), settings.ready()] as const,
        ([on, ready]) => {
          // Only the window with the chat holds the switch, and only once its settings are read: a window whose
          // store is still loading would send the default `false` and turn the ear off.
          if (!ear || !owner || !ready) return
          wanted = on
          setFailure(undefined)
          void ear.setEnabled(on).then(
            (reply) => {
              if (reply.state) apply(reply.state)

              if (reply.error) setFailure(reply.error)
            },
            (error) => {
              setFailure(error instanceof Error ? error.message : String(error))
              settings.speech.setHeyRho(false)
            },
          )
        },
      ),
    )

    // A live talk holds the microphone: the ear closes before the talk listens, and opens after it ends. Said at
    // once, so a window that comes back after a reload lets go of the talk its last document left open.
    createEffect(
      on(talking, (active) => {
        if (owner && ear) void ear.setTalking(active).catch(() => undefined)
      }),
    )

    createEffect(() => {
      if (state()?.status.state === "listening" && listener()) void openMicrophoneNow()
      else closeMicrophone()
    })

    if (ear) {
      onMount(() => {
        const stopState = ear.onState(apply)
        const stopHeard = owner ? ear.onHeard(openTalk) : undefined

        // The settings window only shows the ear, and the switch never tells it: ask what the ear is now.
        if (!owner) void ear.state().then(apply, () => undefined)

        onCleanup(() => {
          stopState()
          stopHeard?.()
        })
      })
    }

    onCleanup(() => {
      disposed = true
      clearInterval(retry)
      retry = undefined
      closeMicrophone()
    })

    return { state, failure }
  },
})

/** A short line where the app shows the microphone's state: open for "Hey Rho", or why it is not. */
export function EarStatusLine() {
  const t = useT()
  const ear = useEar()

  const text = () => {
    if (ear.failure()) return microphoneReason(ear.failure(), t)

    const status = ear.state()?.status

    if (!status) return undefined

    if (status.state === "listening") return t("openrho.voice.hey.listening")

    if (status.state === "downloading")
      return t("openrho.voice.hey.downloading", { percent: Math.floor((status.done / status.total) * 100) })

    if (status.state === "loading") return t("openrho.voice.hey.loading")

    if (status.state === "error") return microphoneReason(status.reason, t)

    return undefined
  }

  const failed = () => ear.state()?.status.state === "error"

  return (
    <Show when={text()}>
      {(words) => (
        <div class="dictation-status" data-phase={ear.state()?.status.state} role={failed() ? "alert" : "status"}>
          <span class="dictation-text">{words()}</span>
        </div>
      )}
    </Show>
  )
}
