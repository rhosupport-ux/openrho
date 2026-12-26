import { createEffect, on, onCleanup, onMount } from "solid-js"
import { createWave, dotPlaces, shades, SIDE, type Shades } from "./draw"
import { inkColour, type InkName, type WaveName } from "./look"

const FRAME_MS = 100

/** Runs `draw` about ten times a second while the window is looked at; once only for people who want no motion. */
function paced(draw: () => void, every = FRAME_MS) {
  const still = matchMedia("(prefers-reduced-motion: reduce)")
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = () => {
    clearTimeout(timer)
    draw()

    if (!still.matches && !document.hidden && document.hasFocus()) timer = setTimeout(run, every)
  }

  onMount(() => {
    window.addEventListener("focus", run)
    document.addEventListener("visibilitychange", run)
    still.addEventListener("change", run)
    run()
  })
  onCleanup(() => {
    clearTimeout(timer)
    window.removeEventListener("focus", run)
    document.removeEventListener("visibilitychange", run)
    still.removeEventListener("change", run)
  })

  return { run, still: () => still.matches }
}

/** A picture in dots of one ink, a slow light passing over it. Dots stay clear of `words`. */
export function DotPicture(props: {
  file: string
  ink: InkName
  grain: number
  words?: () => (HTMLElement | undefined)[]
  /** A small one on a button: darker, and it stands still. */
  small?: boolean
}) {
  let canvas!: HTMLCanvasElement
  let shade: Shades | undefined
  const start = performance.now()

  const paint = () => {
    const context = canvas.getContext("2d")

    if (!context || !shade) return
    const box = canvas.getBoundingClientRect()
    const scale = box.width / SIDE || 1
    const moves = !props.small && !pace.still()

    const holes = (props.words?.() ?? []).flatMap((word) => {
      if (!word) return []
      const range = document.createRange()
      range.selectNodeContents(word)
      const rect = range.getBoundingClientRect()

      return rect.width
        ? [
            {
              left: (rect.left - box.left) / scale - 22,
              top: (rect.top - box.top) / scale - 14,
              right: (rect.right - box.left) / scale + 22,
              bottom: (rect.bottom - box.top) / scale + 14,
            },
          ]
        : []
    })

    const sweep = moves ? (((performance.now() - start) / 5200) % 1) * 3.4 - 1.2 : -9
    const places = dotPlaces(shade, props.grain, sweep, holes)
    const radius = props.grain * 0.33
    context.clearRect(0, 0, SIDE, SIDE)
    context.fillStyle = getComputedStyle(canvas).color
    context.globalAlpha = props.small ? 0.7 : props.ink === "grey" ? 0.27 : 0.4
    context.beginPath()

    for (let index = 0; index < places.length; index += 2) {
      context.moveTo(places[index] + radius, places[index + 1])
      context.arc(places[index], places[index + 1], radius, 0, 7)
    }

    context.fill()
  }

  const pace = paced(paint, props.small ? 2_000_000 : FRAME_MS)

  createEffect(
    on([() => props.file, () => props.grain], ([file, grain]) => {
      const image = new Image()
      let gone = false

      image.onload = () => {
        if (gone) return
        const count = Math.round(SIDE / grain)
        const small = document.createElement("canvas")
        small.width = small.height = count
        const context = small.getContext("2d", { willReadFrequently: true })

        if (!context) return
        // A picture without a ground of its own stands on white.
        context.fillStyle = "#fff"
        context.fillRect(0, 0, count, count)
        const side = Math.min(image.naturalWidth, image.naturalHeight)
        const left = (image.naturalWidth - side) / 2
        const top = (image.naturalHeight - side) / 2
        context.drawImage(image, left, top, side, side, 0, 0, count, count)
        shade = shades(context.getImageData(0, 0, count, count).data, count)
        pace.run()
      }

      image.src = file
      onCleanup(() => {
        gone = true
      })
    }),
  )
  createEffect(on([() => props.ink], () => pace.run(), { defer: true }))

  return <canvas ref={canvas} width={SIDE} height={SIDE} style={{ color: inkColour(props.ink) }} aria-hidden="true" />
}

/** The voice as a wave; `level` says how loud it is now, from 0 to 1. */
export function Wave(props: { level: () => number; wave: WaveName; colour: InkName; lively: number }) {
  let canvas!: HTMLCanvasElement

  onMount(() => {
    const draw = createWave(canvas)
    const still = matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0

    const run = (now: number) => {
      draw({
        level: still.matches ? 0.45 : props.level(),
        swing: 0.35 + (props.lively / 100) * 0.9,
        kind: props.wave,
        seconds: still.matches ? 0 : now / 1000,
      })
      frame = requestAnimationFrame(run)
    }

    frame = requestAnimationFrame(run)
    onCleanup(() => cancelAnimationFrame(frame))
  })

  return <canvas ref={canvas} class="or-wave" style={{ color: inkColour(props.colour) }} aria-hidden="true" />
}

/** A wave nobody speaks into, so its shape can be seen. */
export const humming = () => 0.45 + 0.4 * Math.sin(performance.now() / 420) * Math.sin(performance.now() / 1300)
