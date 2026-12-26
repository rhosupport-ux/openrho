import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { createKeyed } from "@openrho/plugin/gui"
import { atNight, backdrop, type Backdrop } from "../../vendor/rho-backdrop/backdrop.js"
import rings from "../../vendor/rho-backdrop/rings.json"
import { watchBattery } from "./battery"
import { keepClear } from "./clear"
import { softwareDrawn } from "./graphics"

const night = () => document.documentElement.dataset.colorScheme === "dark"

/**
 * The living color behind an editor or a board: dots on rings round a clean middle, drifting by itself and brighter
 * where its parent is touched. The engine stands still for people who asked for less motion and draws nothing in a
 * hidden window; here it also stands still while the battery is low, and where the graphics are drawn by the processor.
 * The app's own bars and panels never wear it. Words that lie on it are picked by `around`: the dots grow small and fade
 * round them.
 */
export default function Living(props: { around?: string }) {
  const [low, setLow] = createSignal(false)

  const software = softwareDrawn(document.createElement("canvas"))

  onMount(() => onCleanup(watchBattery(navigator, setLow)))

  // A canvas of its own for each: the engine moves or stands still from its start to its end.
  return (
    <Show when={software || low()} fallback={<Sky around={props.around} />}>
      <Sky still around={props.around} />
    </Show>
  )
}

function Sky(props: { still?: boolean; around?: string }) {
  let canvas!: HTMLCanvasElement
  let sky: Backdrop | undefined
  const [dark, setDark] = createSignal(night())
  const recipe = () => (dark() ? atNight(rings) : rings)

  onMount(() => {
    const scheme = new MutationObserver(() => setDark(night()))

    scheme.observe(document.documentElement, { attributeFilter: ["data-color-scheme"] })

    try {
      sky = backdrop(canvas, recipe(), { still: props.still })
    } catch {
      // A graphics driver that refuses the drawing leaves the engine's plain gradient, and never takes the editor along.
    }

    const unclear = sky && props.around ? keepClear(canvas, props.around, sky) : undefined

    onCleanup(() => {
      unclear?.()
      scheme.disconnect()
      sky?.stop()
    })
  })

  // By name: a key that is false would never run, and the night would stay when the day comes.
  createKeyed(
    () => (dark() ? "dark" : "light"),
    () => sky?.show(recipe()),
  )

  return <canvas ref={canvas} aria-hidden="true" class="pointer-events-none absolute inset-0 size-full" />
}
