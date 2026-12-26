import { createEffect, createRoot } from "solid-js"
import { mount, type ListenWords } from "../../vendor/rhobear-design/parts/listen-bar/listen-bar.js"
import "../../vendor/rhobear-design/motion/motion.css"
import "../../vendor/rhobear-design/parts/listen-bar/listen-bar.css"
import type { useLanguage } from "@/runtime/i18n/language"
import type { PlayerState } from "./player"
import { NO_SOUND, NO_SPEAKER, STOPPED, type createReader } from "./reader"

type Reader = Pick<ReturnType<typeof createReader>, "open" | "opened" | "waiting">

/** Where the bar keeps its speed. Settings has the same one, so each hears of the other. */
const SPEED = "rb-listen-speed"

/** Keeping the speed is a convenience: a browser that refuses storage must not cost the reading. */
function keepSpeed(rate: number) {
  try {
    localStorage.setItem(SPEED, String(rate))

    return true
  } catch {
    // Full or switched off: the speed is used now, just not kept.
    return false
  }
}

/**
 * The Listen bar under each reply. A reply scrolled out of the list is taken out of the page while it is read, so its
 * bar waits here, and stands there again when the reply comes back.
 */
export function createListenBars(
  reader: Reader,
  speed: { rate: () => number; setRate: (rate: number) => void },
  t: ReturnType<typeof useLanguage>["t"],
) {
  const bars = new Map<string, { place: HTMLElement; shown: boolean; drop: () => void }>()

  const making = () => {
    const wait = reader.waiting()

    return wait?.state === "downloading"
      ? t("voice.read.downloading", { done: Math.round(wait.done / 1e6), total: Math.round(wait.total / 1e6) })
      : t("voice.bar.making")
  }

  // The reader's own reasons are not words for a person.
  const said = (state: PlayerState): PlayerState => {
    if (state.error === NO_SOUND) return { ...state, error: t("voice.read.silent") }

    if (state.error === STOPPED) return { ...state, error: t("voice.read.stopped") }

    if (state.error === NO_SPEAKER) return { ...state, error: t("voice.read.speaker") }

    return state
  }

  const words = (): Partial<ListenWords> => ({
    listen: t("voice.bar.listen"),
    play: t("voice.bar.play"),
    pause: t("voice.bar.pause"),
    again: t("voice.bar.again"),
    stop: t("voice.bar.stop"),
    back: t("voice.bar.back"),
    forward: t("voice.bar.forward"),
    speed: (rate) => t("voice.bar.speed", { rate }),
    making: making(),
    notYet: t("voice.bar.notYet"),
    starting: t("voice.bar.starting"),
    failed: t("voice.read.silent"),
  })

  const make = (id: string, text: () => string) =>
    createRoot((dispose) => {
      const place = document.createElement("span")

      const bar = mount(place, {
        open() {
          const kept = keepSpeed(speed.rate())
          const player = reader.open(id, text())

          // The bar opens at the speed it kept; when storage refused the write it falls back to 1, which is not the
          // person's choice. That first rate is dropped and the reading keeps the speed it was opened at.
          if (!kept) player.rate(speed.rate())

          let opening = !kept

          return {
            ...player,
            state: () => said(player.state()),
            on: (listener) => player.on((state) => listener(said(state))),
            rate(value) {
              if (opening) {
                opening = false

                if (value !== speed.rate()) return
              }

              player.rate(value)

              if (value !== speed.rate()) speed.setRate(value)
            },
          }
        },
      })

      const made = {
        place,
        shown: true,
        drop() {
          bars.delete(id)
          bar.destroy()
          dispose()
        },
      }

      createEffect(() => {
        bar.update({ words: words() })

        // Closed while nobody saw it: nothing to come back to.
        if (reader.opened() !== id && !made.shown) queueMicrotask(made.drop)
      })

      return made
    })

  return (into: HTMLElement, id: string, text: () => string) => {
    const bar = bars.get(id) ?? make(id, text)
    bars.set(id, bar)
    bar.shown = true
    into.append(bar.place)

    return () => {
      bar.shown = false
      bar.place.remove()

      if (reader.opened() !== id) bar.drop()
    }
  }
}
