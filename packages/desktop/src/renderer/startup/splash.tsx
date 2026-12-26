import { OpenRhoMark, type Platform, useLanguage } from "@openrho/app/desktop"
import { createSignal, onCleanup, onMount, Show } from "solid-js"
import "./splash.css"

/** A start this long gets a sentence, so a slow computer does not look like a broken app. */
const SLOW_START_MS = 4_000

export function LoadingSplash(props: {
  deep: boolean
  /** The first start on this computer, when a virus scanner reads every new file. */
  firstStart: boolean
  firstLaunch: boolean
  platform: Platform
  drawingPaused: boolean
  onDrawStart: () => void
  onDrawEnd: () => void
}) {
  const language = useLanguage()
  const [slow, setSlow] = createSignal(false)
  const timer = setTimeout(() => setSlow(true), SLOW_START_MS)
  onCleanup(() => clearTimeout(timer))

  const words = () => (
    <p data-slot="startup-words" role="status" class="min-h-10 max-w-sm px-6 text-center text-sm text-text-weak">
      {slow() ? language.t(props.firstStart ? "desktop.startup.first" : "desktop.startup.slow") : ""}
    </p>
  )

  onMount(() => {
    if (!props.drawingPaused) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const start = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return
      props.onDrawStart()

      if (motion.matches) props.onDrawEnd()
    }

    window.addEventListener("focus", start)
    document.addEventListener("visibilitychange", start)
    motion.addEventListener("change", start)
    start()
    onCleanup(() => {
      window.removeEventListener("focus", start)
      document.removeEventListener("visibilitychange", start)
      motion.removeEventListener("change", start)
    })
  })

  const titlebarHeight = () => {
    const zoom = props.platform.webviewZoom?.() ?? 1

    if (props.platform.os === "macos") return `max(36px, ${36 / zoom}px)`

    if (props.platform.os === "windows" || props.platform.os === "linux")
      return `max(36px, env(titlebar-area-height, ${44 / Math.min(Math.max(zoom, 0.25), 1)}px))`

    return "36px"
  }

  return (
    <Show
      when={props.firstLaunch}
      fallback={
        <div
          data-component="startup-splash"
          class="h-dvh w-screen flex flex-col items-center justify-center gap-6"
          classList={{
            "bg-v2-background-bg-deep": props.deep,
            "bg-v2-background-bg-base": !props.deep,
          }}
        >
          <OpenRhoMark class="size-16 opacity-60 animate-pulse" />
          {words()}
        </div>
      }
    >
      <div
        data-component="first-launch-splash"
        data-drawing={props.drawingPaused ? "pending" : "running"}
        class="h-dvh w-screen bg-v2-background-bg-base"
        style={{
          // Match the default session's titlebar, panel insets, and wordmark position.
          "padding-block-start": `calc(${titlebarHeight()} + ${props.platform.os === "windows" || props.platform.os === "linux" ? 1 : 8}px)`,
          "padding-block-end": "8px",
          "padding-inline": "32px",
        }}
        onAnimationEnd={(event) => {
          if (event.animationName === "first-launch-mark-draw") props.onDrawEnd()
        }}
      >
        <div class="relative size-full">
          <div class="absolute inset-x-0 top-[25.375%]">
            <div class="mx-auto w-full max-w-[720px]">
              <div data-slot="startup-mark" data-slow={slow() ? "" : undefined}>
                <OpenRhoMark class="mx-auto block size-24" />
              </div>
              <div class="mt-8 flex justify-center">{words()}</div>
            </div>
          </div>
        </div>
      </div>
    </Show>
  )
}
