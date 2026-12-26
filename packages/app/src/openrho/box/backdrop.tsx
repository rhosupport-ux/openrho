import { onCleanup, onMount } from "solid-js"
import { createHand, handPace, handScale } from "../motion/hand"
import { orbFrames } from "../../../vendor/rhobear-design/parts/orb-backdrop/orb-frames.js"

// One byte holds 2 x 4 dots, in Braille order.
const BITS = [
  [1, 8],
  [2, 16],
  [4, 32],
  [64, 128],
]

const UNIT = 9

let unpacked: Promise<Uint8Array> | undefined

const frames = () =>
  (unpacked ??= (async () => {
    const bytes = Uint8Array.from(atob(orbFrames.data), (char) => char.charCodeAt(0))
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))

    return new Uint8Array(await new Response(stream).arrayBuffer())
  })())

/**
 * The terminal app's dotted orb behind the empty chat. Dots that would touch `words` are left out. It rests while the
 * window is hidden or without focus, and stands still for people who asked for less motion.
 */
export function OrbBackdrop(props: { words: () => (HTMLElement | undefined)[] }) {
  let canvas: HTMLCanvasElement | undefined

  onMount(() => {
    const context = canvas?.getContext("2d")

    if (!canvas || !context) return
    const { columns, rows, count, fps } = orbFrames
    const cells = columns * rows
    const width = columns * 2 * UNIT
    const height = rows * 4 * UNIT
    canvas.width = width
    canvas.height = height
    const still = matchMedia("(prefers-reduced-motion: reduce)")
    // The orb's own clock, so it can run slower under the hand without jumping.
    let clock = 0
    let drawn = performance.now()
    let pace = 1
    const hand = createHand((value) => {
      pace = handPace(value)
      canvas.style.scale = String(handScale(value))
    })
    // The words lie over the canvas and it takes no pointer, so the whole empty chat listens for the orb's circle.
    const place = canvas.parentElement
    const near = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      const radius = Math.min(box.width, box.height) / 2
      hand.set(Math.hypot(event.clientX - box.x - box.width / 2, event.clientY - box.y - box.height / 2) < radius)
    }
    const left = () => hand.set(false)
    place?.addEventListener("pointermove", near)
    place?.addEventListener("pointerleave", left)
    let data: Uint8Array | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let gone = false

    const draw = () => {
      if (gone || !data || !canvas) return
      const now = performance.now()
      clock += (Math.min(now - drawn, 250) / 1000) * pace
      drawn = now
      const seconds = still.matches ? 0 : clock
      const frame = (Math.floor(seconds * fps) % count) * 3 * cells
      const breath = 0.5 - 0.5 * Math.cos((Math.PI * 2 * seconds) / 5)
      const box = canvas.getBoundingClientRect()
      const scale = box.width / width || 1

      const holes = props.words().flatMap((word) => {
        if (!word) return []
        const range = document.createRange()
        range.selectNodeContents(word)
        const rect = range.getBoundingClientRect()

        return rect.width
          ? [
              {
                left: (rect.left - box.left) / scale - 26,
                top: (rect.top - box.top) / scale - 16,
                right: (rect.right - box.left) / scale + 26,
                bottom: (rect.bottom - box.top) / scale + 16,
              },
            ]
          : []
      })

      context.clearRect(0, 0, width, height)
      context.fillStyle = getComputedStyle(canvas).color

      for (let layer = 0; layer < 3; layer++) {
        context.globalAlpha = [0.13, 0.2, 0.26][layer] + 0.05 * breath
        context.beginPath()

        for (let cell = 0; cell < cells; cell++) {
          const dots = data[frame + layer * cells + cell]

          if (!dots) continue
          const column = cell % columns
          const row = Math.floor(cell / columns)

          for (let y = 0; y < 4; y++) {
            for (let x = 0; x < 2; x++) {
              if (!(dots & BITS[y][x])) continue
              const left = (column * 2 + x + 0.5) * UNIT
              const top = (row * 4 + y + 0.5) * UNIT

              if (holes.some((h) => left > h.left && left < h.right && top > h.top && top < h.bottom)) continue
              context.moveTo(left + 2.9, top)
              context.arc(left, top, 2.9, 0, 7)
            }
          }
        }

        context.fill()
      }

      schedule()
    }

    const schedule = () => {
      clearTimeout(timer)

      if (!still.matches && !document.hidden && document.hasFocus()) timer = setTimeout(draw, 1000 / fps)
    }

    const sizes = new ResizeObserver(() => draw())
    sizes.observe(canvas)
    window.addEventListener("focus", draw)
    document.addEventListener("visibilitychange", schedule)
    still.addEventListener("change", draw)
    void frames().then((value) => {
      data = value
      draw()
    })
    // The words come after the canvas: once more when they have their place.
    void document.fonts.ready.then(draw)

    onCleanup(() => {
      gone = true
      clearTimeout(timer)
      sizes.disconnect()
      hand.destroy()
      place?.removeEventListener("pointermove", near)
      place?.removeEventListener("pointerleave", left)
      window.removeEventListener("focus", draw)
      document.removeEventListener("visibilitychange", schedule)
      still.removeEventListener("change", draw)
    })
  })

  return <canvas ref={canvas} aria-hidden="true" />
}
