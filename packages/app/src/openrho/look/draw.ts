import type { WaveName } from "./look"

// Bayer's 8 by 8 order: a grey becomes a regular pattern of dots and not noise.
const ORDER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
]

/** The side of a drawn picture; the page scales it. */
export const SIDE = 760

export type Shades = { readonly count: number; readonly dark: Float32Array }

type Hole = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** How dark each dot's place in the picture is, from 0 to 1, with the picture's own light and dark spread over it. */
export function shades(pixels: Uint8ClampedArray, count: number): Shades {
  const light = new Float32Array(count * count)

  for (let index = 0; index < light.length; index++) {
    const at = index * 4
    light[index] = (pixels[at] * 0.3 + pixels[at + 1] * 0.59 + pixels[at + 2] * 0.11) / 255
  }

  const sorted = light.slice().sort()
  const low = sorted[Math.floor(sorted.length * 0.02)]
  const high = sorted[Math.floor(sorted.length * 0.94)] || 1
  // One colour has no light and dark to spread.
  const dark = light.map((value) => 1 - (high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : value))

  return { count, dark }
}

/** The dots of one moment, as x and y pairs. `sweep` is where the slow light stands; the words keep free ground. */
export function dotPlaces(shade: Shades, grain: number, sweep: number, holes: readonly Hole[] = []) {
  const places: number[] = []

  for (let row = 0; row < shade.count; row++) {
    for (let column = 0; column < shade.count; column++) {
      const x = (column / shade.count) * 2 - 1
      const y = (row / shade.count) * 2 - 1
      const out = Math.hypot(x, y)

      if (out > 1) continue
      const edge = 1 - Math.max(0, out - 0.82) * 4
      const shine = 0.16 * Math.exp(-(((x + y * 0.5 - sweep) / 0.16) ** 2))
      const need = (ORDER[(row % 8) * 8 + (column % 8)] + 0.5) / 64

      if (shade.dark[row * shade.count + column] * edge + shine < need * 0.94 + 0.04) continue
      const left = (column + 0.5) * grain
      const top = (row + 0.5) * grain

      if (holes.some((hole) => left > hole.left && left < hole.right && top > hole.top && top < hole.bottom)) continue
      places.push(left, top)
    }
  }

  return places
}

const PAST = 96

/** Draws the voice as a wave. `level` is 0 to 1 and `swing` how far it goes; returns the painter of one moment. */
export function createWave(canvas: HTMLCanvasElement) {
  const past = new Float32Array(PAST)
  let value = 0

  return (input: { level: number; swing: number; kind: WaveName; seconds: number }) => {
    const context = canvas.getContext("2d")

    if (!context) return
    const { swing, kind, seconds } = input
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const ratio = Math.min(2, window.devicePixelRatio || 1)

    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }

    // Quick to rise and slow to fall, as an ear hears it.
    value += (input.level - value) * (input.level > value ? 0.5 : 0.16)
    past.copyWithin(0, 1)
    past[PAST - 1] = value
    const before = (steps: number) => past[PAST - 1 - Math.min(PAST - 1, Math.round(steps))] * swing
    const middle = height / 2
    const reach = middle * 0.92
    const now = Math.min(1, value * swing)

    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.globalAlpha = 1
    context.fillStyle = context.strokeStyle = getComputedStyle(canvas).color
    context.lineCap = context.lineJoin = "round"
    context.lineWidth = 3

    if (kind === "bars") {
      const count = Math.max(1, Math.min(41, Math.floor(width / 10)))
      const gap = width / count
      const thick = Math.min(6, gap * 0.5)

      for (let index = 0; index < count; index++) {
        const off = Math.abs(index - (count - 1) / 2)
        const beat = 0.55 + 0.45 * Math.sin(index * 1.9 + seconds * 5)
        const tall = Math.max(thick, Math.min(1, before(off * 1.6)) * reach * 2 * beat * (1 - (off / count) * 1.2))
        context.beginPath()
        context.roundRect(index * gap + (gap - thick) / 2, middle - tall / 2, thick, tall, thick / 2)
        context.fill()
      }
    }

    if (kind === "line") {
      context.beginPath()

      for (let x = 0; x <= width; x += 3) {
        const part = x / width
        const turn = Math.sin(part * 22 - seconds * 7) * Math.sin(part * 7 + seconds * 1.7)
        context.lineTo(x, middle + turn * reach * now * Math.sin(Math.PI * part) ** 2)
      }

      context.stroke()
    }

    if (kind === "ribbon") {
      for (let band = 0; band < 4; band++) {
        context.globalAlpha = 0.22 + band * 0.1
        context.beginPath()

        for (const back of [false, true]) {
          for (let step = 0; step <= width; step += 6) {
            const x = back ? width - step : step
            const part = x / width
            const bend = Math.sin(part * (5 + band) - seconds * (1.6 + band * 0.4) + band)
            const y = bend * reach * now * Math.sin(Math.PI * part) ** 1.5
            context.lineTo(x, middle + (back ? y * 0.35 + 3 : y))
          }
        }

        context.fill()
      }
    }

    if (kind === "ring") {
      const radius = Math.min(width, height) * 0.3

      for (let ring = 0; ring < 3; ring++) {
        context.globalAlpha = 1 - ring * 0.32
        context.beginPath()

        for (let step = 0; step <= 120; step++) {
          const angle = (step / 120) * Math.PI * 2
          const bump = Math.sin(angle * (3 + ring) + seconds * (2 + ring))
          const far = radius + (bump + ring) * now * radius * 0.3
          context.lineTo(width / 2 + Math.cos(angle) * far, middle + Math.sin(angle) * far)
        }

        context.closePath()
        context.stroke()
      }
    }

    if (kind === "dots") {
      const columns = Math.floor(width / 11)
      const rows = Math.floor(height / 11)

      for (let column = 0; column < columns; column++) {
        const off = Math.abs(column - (columns - 1) / 2)
        const tall = Math.min(1, before(off * 1.3)) * (1 - off / columns)

        for (let row = 0; row < rows; row++) {
          const lit = Math.abs(row - (rows - 1) / 2) / (rows / 2) < tall * 1.1 + 0.06
          context.globalAlpha = lit ? 1 : 0.13
          context.beginPath()
          context.arc(((column + 0.5) * width) / columns, ((row + 0.5) * height) / rows, lit ? 3.2 : 1.8, 0, 7)
          context.fill()
        }
      }
    }
  }
}
