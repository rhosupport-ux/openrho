import { useTheme } from "@openrho/ui/theme/context"
import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import mark from "../../../vendor/openrho-marks/app-icon-512.png"
import day from "@openrho/ui/film/claw.webm"
import night from "@openrho/ui/film/claw-night.webm"

const KEY = "openrho:opening"

/** Raise it with a big update to play the opening once more. */
const EDITION = "1"

const DRAWN_MS = 1600

/** A film that has not started by now is not going to be worth the wait. */
const LOAD_MS = 1500

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export const openingSeen = () => {
  try {
    return localStorage.getItem(KEY) === EDITION
  } catch {
    // Storage is closed to us: an opening on every start would nag.
    return true
  }
}

export const markOpeningSeen = () => {
  try {
    localStorage.setItem(KEY, EDITION)
  } catch {
    /* Nothing to remember it with. */
  }
}

/**
 * The two-second film. Any key or click ends it; where it can't play, the drawn opening tells the same story. Left in
 * place after its end, it holds its last picture.
 */
export function Opening(props: { onEnd: (filmed: boolean) => void }) {
  const language = useLanguage()
  const theme = useTheme()
  const [drawn, setDrawn] = createSignal(false)
  const [over, setOver] = createSignal(false)
  const timers = new Set<number>()
  let ended = false
  let video: HTMLVideoElement | undefined

  const end = (filmed: boolean) => {
    if (ended) return
    ended = true
    setOver(true)
    props.onEnd(filmed)
  }

  const draw = () => {
    if (ended || drawn()) return
    setDrawn(true)
    timers.add(window.setTimeout(() => end(false), DRAWN_MS))
  }

  const skip = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()

    if (ended) return

    // Straight to the last picture, which may be held a while. A film that never loaded has none: the mark stands in.
    const seekable = !drawn() && !!video && Number.isFinite(video.duration)

    if (seekable && video) {
      video.pause()
      video.currentTime = video.duration
    }

    if (!seekable) setDrawn(true)
    end(seekable)
  }

  onMount(() => {
    if (calm()) {
      setDrawn(true)

      return end(false)
    }

    window.addEventListener("keydown", skip, { capture: true })
    timers.add(window.setTimeout(() => video && video.currentTime === 0 && draw(), LOAD_MS))
    video?.play().catch(draw)
  })

  onCleanup(() => {
    window.removeEventListener("keydown", skip, { capture: true })
    timers.forEach((timer) => clearTimeout(timer))
  })

  return (
    <div
      class="first-opening"
      role="img"
      aria-label={language.t("openrho.first.opening")}
      data-drawn={drawn() ? "" : undefined}
      onClick={skip}
    >
      <Show when={!drawn()} fallback={<img src={mark} alt="" />}>
        <video
          ref={video}
          src={theme.mode() === "dark" ? night : day}
          muted
          playsinline
          preload="auto"
          onEnded={() => end(true)}
          onError={draw}
        />
      </Show>
      <Show when={!over()}>
        <span aria-hidden="true">{language.t("openrho.first.anyKey")}</span>
      </Show>
    </div>
  )
}
