import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { Button } from "@openrho/ui/button"
import { Icon } from "@openrho/ui/icon"
import { IconButton } from "@openrho/ui/icon-button"
import { Keybind } from "@openrho/ui/keybind"
import { Loader } from "@openrho/ui/loader"
import { Tooltip } from "@openrho/ui/tooltip"
import type { ComposerModel } from "@/composer/model"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useCommand } from "@/shell/commands/command"
import { useReader } from "@/voice-read/context"
import { createDictation, type Dictation } from "./dictation"
import { openMicrophone } from "./capture"
import { microphone } from "./one-microphone"
import { microphoneWords } from "./microphone"
import { useEars } from "./ears"
import { talking } from "@/voice/live"
import { useVoice } from "@/voice/context"
import "./dictation.css"

// Shorter than this is a tap, which listens until the next one; longer is a hold, which listens until it is let go.
const HOLD_MS = 400

const megabytes = (bytes: number) => Math.round(bytes / 1e6)

export type DictationControl = ReturnType<typeof useDictation>

/** Speaking into this question box: undefined where the app cannot listen (the web app). */
export function useDictation(model: ComposerModel, onListen?: () => void) {
  const platform = usePlatform()

  // Before the reader and the talk: the box also stands where the app has neither.
  if (platform.platform !== "desktop" || !platform.dictation) return

  const language = useLanguage()
  const command = useCommand()
  const reader = useReader().reader

  const ears = useEars()
  const voice = useVoice()

  if (!ears) return

  const dictation = createDictation({
    platform: ears,
    allowed: platform.requestMicrophone,
    open: openMicrophone,
    takes: microphone.take,
    box: () => model.dictation,
    visible: model.dictation.visible,
    onSpeech: (speaking) => {
      // A new answer that began while the person talks waits too.
      if (speaking) reader?.hold()
    },
    onFinished: () => model.restoreFocus(),
  })

  createEffect(
    on(
      () => dictation.phase().type,
      (phase) => {
        if (phase !== "starting" && phase !== "listening") return
        reader?.hold()
        onListen?.()

        // One microphone: what is dictated here is not said to the talk as well.
        if (talking() && voice.view().canMute && !voice.view().muted) voice.mute()
      },
    ),
  )

  // Sent or cleared while listening: the microphone goes off at once, not at the next word.
  createEffect(
    on(
      () => !model.dictation.text().trim(),
      (blank, before) => {
        if (blank && before === false && dictation.phase().type === "listening") dictation.cancel()
      },
    ),
  )

  const [held, setHeld] = createSignal<{ at: number; starts: boolean }>()

  /** A key or the button went down. */
  const down = () => {
    if (held()) return
    const starts = !dictation.busy()

    if (starts && !model.dictation.visible()) return
    setHeld({ at: performance.now(), starts })

    if (starts) dictation.start()
    else dictation.finish()
  }

  const up = () => {
    const press = held()
    setHeld(undefined)

    if (press?.starts && performance.now() - press.at >= HOLD_MS) dictation.release()
  }

  createEffect(() => {
    if (!held()) return
    makeEventListener(window, "pointerup", up)
    makeEventListener(window, "pointercancel", up)
    // Any key of the shortcut let go: macOS does not report the others while Command is down.
    makeEventListener(window, "keyup", up)
    makeEventListener(window, "blur", up)
  })

  command.register("dictation", () => [
    {
      id: "prompt.dictate",
      title: language.t("dictation.command"),
      description: language.t("dictation.command.description"),
      category: language.t("command.category.session"),
      keybind: "mod+shift+space",
      disabled: model.mode() === "shell",
      onSelect: (source) => {
        // A held key repeats; only its first press counts.
        if (source === "keybind") return down()

        if (dictation.busy()) return dictation.finish()

        if (model.dictation.visible()) dictation.start()
      },
    },
  ])
  onCleanup(() => setHeld(undefined))

  return { dictation, down }
}

export function DictationButton(props: { dictation: DictationControl }) {
  const language = useLanguage()
  const command = useCommand()

  return (
    <Show when={props.dictation}>
      {(control) => {
        const phase = () => control().dictation.phase()
        const listening = () => phase().type === "listening"

        return (
          <Tooltip
            placement="top"
            inactive={control().dictation.busy()}
            value={
              <>
                {language.t("dictation.button")}
                <Keybind keys={command.keybindParts("prompt.dictate")} variant="neutral" />
              </>
            }
          >
            <IconButton
              data-action="composer-dictate"
              data-listening={listening() ? "" : undefined}
              type="button"
              variant="ghost-muted"
              class="dictation-button me-1 size-7 rounded-md"
              style={{ "--dictation-level": control().dictation.level() }}
              aria-pressed={control().dictation.busy()}
              aria-label={language.t(listening() ? "dictation.stop" : "dictation.button")}
              icon={
                phase().type === "starting" || phase().type === "finishing" ? (
                  <Loader class="size-4" />
                ) : (
                  <Icon name="microphone" />
                )
              }
              // The caret stays in the question box, where the words go.
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => event.button === 0 && control().down()}
              onClick={(event) => {
                // A pointer already did its work on the way down; this is Enter, Space or a screen reader.
                if (event.detail !== 0) return

                if (control().dictation.busy()) return control().dictation.finish()
                control().dictation.start()
              }}
            />
          </Tooltip>
        )
      }}
    </Show>
  )
}

/** The line above the question box: who is listening, how far the download is, or what went wrong. */
export function DictationStatus(props: { dictation: DictationControl }) {
  return (
    <Show when={props.dictation && props.dictation.dictation.phase().type !== "idle" && props.dictation.dictation}>
      {(dictation) => <StatusLine dictation={dictation()} />}
    </Show>
  )
}

/** What a dictation is doing, or what went wrong with it. */
export function StatusLine(props: { dictation: Dictation }) {
  const language = useLanguage()
  const phase = () => props.dictation.phase()

  const downloading = createMemo(() => {
    const value = phase()

    return value.type === "downloading" ? value : undefined
  })

  const failed = createMemo(() => {
    const value = phase()

    return value.type === "failed" ? value : undefined
  })

  const source = () => {
    const value = phase()

    return value.type === "listening" || value.type === "finishing" ? value.source : undefined
  }

  const other = () => (downloading()?.hostedReady ? "rhobear" : failed()?.other)

  const text = () => {
    const value = phase()

    if (value.type === "downloading")
      return language.t("dictation.downloading", { done: megabytes(value.done), total: megabytes(value.total) })

    if (value.type === "downloaded") return language.t("dictation.downloaded")

    if (value.type === "failed") {
      const words = microphoneWords(value.reason)

      return words ? language.t(words) : (value.message ?? "")
    }

    if (value.type === "starting") return language.t("dictation.starting")

    if (value.type === "finishing") return language.t("dictation.finishing")

    return language.t(`dictation.listening.${source() ?? "local"}`)
  }

  return (
    <div class="dictation-status" data-phase={phase().type} role={failed() ? "alert" : "status"}>
      <Show when={phase().type === "listening"}>
        <span class="dictation-level" aria-hidden="true" style={{ "--dictation-level": props.dictation.level() }} />
      </Show>
      <span class="dictation-text">{text()}</span>
      <Show when={downloading()}>
        {(value) => (
          <progress
            class="dictation-progress"
            max={value().total}
            value={value().done}
            aria-label={language.t("dictation.progress")}
          />
        )}
      </Show>
      <span class="dictation-actions" onMouseDown={(event) => event.preventDefault()}>
        <Show when={other()}>
          {(source) => (
            <Button size="small" variant="ghost" onClick={() => void props.dictation.use(source())}>
              {language.t(source() === "rhobear" ? "dictation.useRhobear" : "dictation.useLocal")}
            </Button>
          )}
        </Show>
        <Show when={downloading()}>
          <Button size="small" variant="ghost" onClick={props.dictation.cancelDownload}>
            {language.t("common.cancel")}
          </Button>
        </Show>
        <Show when={failed() || phase().type === "downloaded"}>
          <IconButton
            size="small"
            variant="ghost-muted"
            icon={<Icon name="close" />}
            aria-label={language.t("common.dismiss")}
            onClick={props.dictation.cancel}
          />
        </Show>
      </span>
    </div>
  )
}
