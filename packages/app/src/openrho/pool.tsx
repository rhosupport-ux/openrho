import { onCleanup, onMount } from "solid-js"
import { orbInPool } from "../../vendor/rhobear-design/parts/orb-at-work/orb-in-pool.js"

type Ring = { x: number; y: number; t: number }

/** What a place can ask of its pool: a ring from a point of the window, as if something had touched it there. */
export type PoolHandle = { ring: (x: number, y: number) => void }

const DAY = { ink: "#1d1d1f", ball: "#5d626b" }

const NIGHT = { ink: "#f5f5f7", ball: "#c6c8cd" }

const STEP = 13

const RINGS = 6

const smooth = (from: number, to: number, value: number) => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)))

  return part * part * (3 - 2 * part)
}

/**
 * Our orb in a pool of needles that answers the finger. The drawing is the phone's (after the MIT-licensed "Resonance"
 * design, Copyright (c) 2026 Anomaly), so a computer and a phone that pair show the same water.
 */
export function Pool(props: { x?: number; y?: number; r?: number; ref?: (pool: PoolHandle) => void }) {
  let canvas!: HTMLCanvasElement

  onMount(() => {
    const pen = canvas.getContext("2d")

    if (!pen) return
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    // The page's own ink says whether it is night here, whatever the system says.
    const [red = 0] = (getComputedStyle(canvas).color.match(/[\d.]+/g) ?? []).map(Number)
    const look = red > 128 ? NIGHT : DAY
    const orb = orbInPool(look)
    const rings: Ring[] = []
    let finger: Ring | null = null
    let frame = 0

    const spot = (x: number, y: number): Ring => {
      const box = canvas.getBoundingClientRect()

      return { x: x - box.left, y: y - box.top, t: performance.now() }
    }

    const drop = (ring: Ring) => {
      rings.push(ring)

      if (rings.length > RINGS) rings.shift()
    }

    const down = (event: PointerEvent) => {
      finger = spot(event.clientX, event.clientY)
      drop(finger)
    }

    const move = (event: PointerEvent) => {
      if (!finger) return
      const next = spot(event.clientX, event.clientY)

      if (Math.hypot(next.x - finger.x, next.y - finger.y) <= 34) return
      drop(next)
      finger = next
    }

    const up = () => (finger = null)

    const draw = (now: number) => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const scale = Math.min(2, devicePixelRatio || 1)
      const time = still ? 2 : now / 1000
      const r = props.r ?? 104

      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale)
        canvas.height = Math.round(height * scale)
      }

      pen.setTransform(scale, 0, 0, scale, 0, 0)
      pen.clearRect(0, 0, width, height)
      pen.lineCap = "round"
      pen.strokeStyle = look.ink
      const midX = width * (props.x ?? 0.5)
      const midY = height * (props.y ?? 0.42)
      const wave = (Math.PI * 2) / (10 * STEP)
      const far = Math.max(width, height) * 0.62

      for (let row = -Math.ceil(midY / STEP); row * STEP + midY < height; row++)
        for (let column = -Math.ceil(midX / STEP); column * STEP + midX < width; column++) {
          const qx = (column + 0.5) * STEP
          const qy = (row + 0.5) * STEP
          const length = Math.hypot(qx, qy)
          const out = length - r

          if (out < 8) continue
          const away = 1 - smooth(far * 0.35, far, length)

          if (away < 0.02) continue
          const cx = midX + qx
          const cy = midY + qy
          const around = Math.atan2(qy, qx)
          const a = (0.8 * (0.7 + 0.3 * Math.sin(around - time * 0.4))) / (1 + out / 230)
          const phase = wave * (out * 0.62 + Math.sin(around * 2 - time * 0.5) * 10) - time * 2.1
          const square = length * length
          let zx = a * Math.cos(phase)
          const zy = a * Math.sin(phase)
          let tx = (-a * a * (qx * qx - qy * qy)) / square
          let ty = (-a * a * 2 * qx * qy) / square

          for (const ring of rings) {
            const age = (now - ring.t) / 1000
            const dx = cx - ring.x
            const dy = cy - ring.y
            const d = Math.hypot(dx, dy) + 0.01
            const w = 1.5 * Math.exp(-(((d - 300 * age) / 30) ** 2)) * Math.exp(-age * 1.3)

            if (w < 0.02) continue
            zx += w
            tx -= (w * w * 1.6 * (dx * dx - dy * dy)) / (d * d)
            ty -= (w * w * 3.2 * dx * dy) / (d * d)
          }

          const high = Math.hypot(zx, zy)
          const lit = Math.min(1, high * Math.pow(0.5 + (0.5 * zx) / (high + 1e-4), 1.4) * 1.06)
          const turn = 0.5 * Math.atan2(ty, tx)
          const half = STEP * (0.01 + 0.42 * Math.pow(lit, 0.78))
          pen.globalAlpha = (0.18 + 0.8 * Math.pow(lit, 0.6)) * away
          pen.lineWidth = 0.9 + 0.7 * lit
          pen.beginPath()
          pen.moveTo(cx - Math.cos(turn) * half, cy - Math.sin(turn) * half)
          pen.lineTo(cx + Math.cos(turn) * half, cy + Math.sin(turn) * half)
          pen.stroke()
        }

      pen.globalAlpha = 1
      orb.draw(pen, { x: midX, y: midY, r, now, rings, finger, still })

      if (!still) frame = requestAnimationFrame(draw)
    }

    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    frame = requestAnimationFrame(draw)
    // A still picture is drawn again when its place changes size.
    const sizes = still ? new ResizeObserver(() => draw(0)) : undefined
    sizes?.observe(canvas)
    onCleanup(() => {
      cancelAnimationFrame(frame)
      sizes?.disconnect()
      window.removeEventListener("pointerup", up)
    })
    props.ref?.({ ring: (x, y) => drop(spot(x, y)) })
  })

  return <canvas class="or-pool" ref={canvas} aria-hidden="true" />
}
