import { gunzipSync } from "node:zlib"
import { Renderable, RGBA, type OptimizedBuffer, type RenderableOptions, type RenderContext } from "@opentui/core"
import { extend } from "@opentui/solid"
import { tint } from "../theme/color"
import { orbFrames } from "./orb-watermark-frames"

type TierName = keyof typeof orbFrames
const tiers = [
  { name: "regular", minWidth: 100, minHeight: 34 },
  { name: "compact", minWidth: 56, minHeight: 22 },
] as const
type Palette = readonly (readonly RGBA[])[]
const FPS = 12
const levels = 39

export function orbTier(width: number, height: number) {
  return tiers.find((tier) => width >= tier.minWidth && height >= tier.minHeight)
}

export function supportsBraille(platform: string, env: Record<string, string | undefined>) {
  const term = env.TERM?.toLowerCase()
  if (env.NO_COLOR !== undefined || /^(dumb|linux|cons25|vt100|vt220)(?:$|-)/.test(term ?? "")) return false
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG
  if (locale && !/utf-?8/i.test(locale)) return false
  // The host font cannot be probed over a PTY. Legacy conhost is opt-out by
  // default; recognize terminals on Windows that supply their own font.
  return (
    platform !== "win32" ||
    !!(
      env.WT_SESSION ||
      env.ConEmuANSI === "ON" ||
      /^(vscode|wezterm|mintty|alacritty|rio|ghostty)$/i.test(env.TERM_PROGRAM ?? "")
    )
  )
}

const bands = [
  [0.17, 0.24],
  [0.25, 0.34],
  [0.29, 0.42],
] as const

// The approved mock's terminal grounds and inks (rhobear-design tokens), per mode.
const mock = {
  dark: [RGBA.fromHex("#121212"), RGBA.fromHex("#f5f5f7")],
  light: [RGBA.fromHex("#ffffff"), RGBA.fromHex("#1d1d1f")],
} as const

export function luminance(color: RGBA) {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)
}

function contrast(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Each tone keeps the contrast its tint has against the mock's ground, measured against this theme's ground. */
export function orbPalette(ground: RGBA, foreground: RGBA, accent: RGBA): Palette {
  const groundLuma = luminance(ground)
  const [mockGround, mockInk] = groundLuma < luminance(foreground) ? mock.dark : mock.light
  const mockLuma = luminance(mockGround)
  return bands.map(([rest, peak], layer) => {
    const ink = layer === 2 ? tint(foreground, accent, 0.08) : foreground
    return Array.from({ length: levels + 1 }, (_, level) => {
      const fraction = rest + ((peak - rest) * level) / 100
      const want = contrast(luminance(tint(mockGround, mockInk, fraction)), mockLuma)
      let low = 0
      let high = 1
      for (let step = 0; step < 16; step++) {
        const middle = (low + high) / 2
        if (contrast(luminance(tint(ground, ink, middle)), groundLuma) < want) low = middle
        else high = middle
      }
      return tint(ground, ink, high)
    })
  })
}

const masks = [
  [1, 8],
  [2, 16],
  [4, 32],
  [64, 128],
] as const
// The low byte stays in the source cell. The high byte moves to its neighbour.
const shifts = [-1, 0, 1, 2].map((shift) =>
  Uint16Array.from({ length: 256 }, (_, dots) =>
    masks.reduce(
      (result, row, y) =>
        row.reduce((bits, bit, x) => {
          const target = y + shift
          const carry = target < 0 || target > 3
          return dots & bit ? bits | ((masks[(target + 4) % 4]?.[x] ?? 0) << (carry ? 8 : 0)) : bits
        }, result),
      0,
    ),
  ),
)
const decoded = new Map<TierName, Buffer>()
const transparent = RGBA.fromInts(0, 0, 0, 0)

type Options = RenderableOptions<HomeWatermarkRenderable> & {
  tier?: TierName
  palette?: Palette
  animate?: boolean
}

export class HomeWatermarkRenderable extends Renderable {
  private name: TierName = "compact"
  private elapsed = 0
  private colors?: Palette
  private drawn = ""
  // The Braille code point drawn in each cell, 0 where the cell is empty.
  private ink = new Uint16Array(0)

  constructor(ctx: RenderContext, { tier, palette, animate, ...options }: Options = {}) {
    super(ctx, { ...options, buffered: true, animationFps: animate ? FPS : undefined })
    this.name = tier ?? "compact"
    this.colors = palette
  }

  set tier(value: TierName) {
    this.name = value
    this.requestRender()
  }

  set palette(value: Palette) {
    this.colors = value
    this.drawn = ""
    this.requestRender()
  }

  set animate(value: boolean) {
    this.animationFps = value ? FPS : undefined
    if (!value) this.elapsed = 0
    this.requestRender()
  }

  protected override onAnimationTick(deltaTime: number) {
    this.elapsed += deltaTime / 1000
    this.requestRender()
  }

  protected override renderSelf(buffer: OptimizedBuffer) {
    const palette = this.colors
    if (!palette || buffer !== this.frameBuffer) return
    const key = `${this.name}:${buffer.width}x${buffer.height}:${this.elapsed}`
    if (key === this.drawn) return
    this.drawn = key
    buffer.clear(transparent)
    if (this.ink.length !== this.width * this.height) this.ink = new Uint16Array(this.width * this.height)
    else this.ink.fill(0)
    const { data, columns, rows, fps, count } = orbFrames[this.name]
    let frames = decoded.get(this.name)
    if (!frames) {
      frames = gunzipSync(Buffer.from(data, "base64"))
      decoded.set(this.name, frames)
    }
    const seconds = this.elapsed
    const cells = columns * rows
    const offset = (Math.floor(seconds * fps) % count) * 3 * cells
    const band = 0.38
    const sweep = -band + Math.min((seconds % 4) / 4 / 0.32, 1) * (1 + 2 * band)
    const breath = 0.5 - 0.5 * Math.cos((Math.PI * 2 * seconds) / 5)
    const phase = Math.round(3 * breath)
    const step = phase === 0 ? 1 : -1
    const shift = shifts[phase]!
    const left = Math.floor((this.width - columns) / 2)
    const top = Math.floor((this.height - rows) / 2)
    const first = Math.max(-top, -1)
    const last = Math.min(this.height - top, rows + 1)

    buffer.withBuffers(({ char, fg, width }) => {
      for (let y = first; y < last; y++) {
        const neighbour = y + step
        for (let x = 0; x < columns; x++) {
          let dots = 0
          let strength = 0
          for (let layer = 0; layer < 3; layer++) {
            const start = offset + layer * cells + x
            const same = y >= 0 && y < rows ? shift[frames[start + y * columns]!]! & 255 : 0
            const carry = neighbour >= 0 && neighbour < rows ? shift[frames[start + neighbour * columns]!]! >> 8 : 0
            dots |= same | carry
            if (same || carry) strength = layer
          }
          if (!dots) continue
          const diagonal = (x + rows - 1 - y) / (columns + rows - 2)
          const distance = Math.abs(diagonal - sweep)
          const shine = distance < band ? 0.33 * (0.5 + 0.5 * Math.cos((Math.PI * distance) / band)) : 0
          const color = palette[strength]![Math.round((0.06 * breath + shine) * 100)]!.buffer
          const cell = (top + y) * width + left + x
          const rgba = cell * 4
          char[cell] = 0x2800 + dots
          fg.set(color, rgba)
          if (left + x >= 0 && left + x < this.width && top + y >= 0 && top + y < this.height)
            this.ink[(top + y) * this.width + left + x] = 0x2800 + dots
        }
      }
    })
  }

  /** Runs after the whole screen is painted: blanks every orb cell that touches text. Box-drawing borders get no
   * ring, so the orb still shows inside the see-through composer, next to its words. */
  clearAround(buffer: OptimizedBuffer) {
    const ink = this.ink
    if (this.isDestroyed || ink.length !== this.width * this.height) return
    const originX = this.screenX
    const originY = this.screenY
    const columns = this.width
    buffer.withBuffers(({ char, width }) => {
      const height = char.length / width
      const art = (x: number, y: number) => {
        const local = (y - originY) * columns + x - originX
        return (
          x >= originX &&
          x < originX + columns &&
          y >= originY &&
          ink[local] !== 0 &&
          char[y * width + x] === ink[local]
        )
      }
      const isText = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return false
        const code = char[y * width + x]!
        return code !== 0x20 && code !== 0 && (code < 0x2500 || code > 0x257f) && !art(x, y)
      }
      // Words on one row with gaps of up to three spaces are one run, so no dot lands between hints.
      const inRun = (x: number, y: number) =>
        (isText(x - 1, y) || isText(x - 2, y) || isText(x - 3, y)) &&
        (isText(x + 1, y) || isText(x + 2, y) || isText(x + 3, y))
      const touches = (x: number, y: number) => {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isText(x + dx, y + dy)) return true
        return false
      }
      const blank: number[] = []
      for (let y = Math.max(originY, 0); y < Math.min(originY + this.height, height); y++) {
        for (let x = Math.max(originX, 0); x < Math.min(originX + columns, width); x++) {
          if (art(x, y) && (touches(x, y) || inRun(x, y))) blank.push(y * width + x)
        }
      }
      for (const cell of blank) char[cell] = 0x20
    })
  }
}

extend({ rho_home_watermark: HomeWatermarkRenderable })

declare module "@opentui/solid" {
  interface OpenTUIComponents {
    rho_home_watermark: typeof HomeWatermarkRenderable
  }
}
