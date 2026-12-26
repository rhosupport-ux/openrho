import type { OrbGesture } from "../shared"

// A second press within this makes it a double click, so one press waits this long before it talks.
const DOUBLE_MS = 250

// Less than this is a press with a shaky hand, not a drag.
const DRAG_PX = 5

// The last tenth of a second of a drag says how fast it was thrown.
const TRAIL_MS = 100

const THROW_SPEED = 350

type Point = { x: number; y: number; at: number }

/** Turns the pointer into what the person meant: talk, open the chat, move the orb or throw it. */
export function createOrbGestures(send: (gesture: OrbGesture) => void, { double = true } = {}) {
  let grab: { from: Point; moved: boolean; trail: Point[] } | undefined
  let press: ReturnType<typeof setTimeout> | undefined

  return {
    down(point: Point) {
      grab = { from: point, moved: false, trail: [point] }
      send({ type: "grab" })
    },
    move(point: Point) {
      if (!grab) return
      const dx = point.x - grab.from.x
      const dy = point.y - grab.from.y
      grab.moved ||= Math.hypot(dx, dy) > DRAG_PX

      if (!grab.moved) return
      grab.trail = [...grab.trail.filter((old) => point.at - old.at <= TRAIL_MS), point]
      send({ type: "drag", dx, dy })
    },
    up(at: number) {
      const ended = grab
      grab = undefined

      if (!ended) return

      if (ended.moved) {
        send({ type: "drop" })
        const [first] = ended.trail
        const last = ended.trail.at(-1)
        const seconds = first && last ? (last.at - first.at) / 1000 : 0

        // Held still before letting go: put down, not thrown.
        if (!first || !last || seconds < 0.012 || at - last.at > TRAIL_MS) return
        const vx = (last.x - first.x) / seconds
        const vy = (last.y - first.y) / seconds

        if (Math.hypot(vx, vy) > THROW_SPEED) send({ type: "throw", vx, vy })

        return
      }

      if (!double) return send({ type: "open" })

      if (press) {
        clearTimeout(press)
        press = undefined

        return send({ type: "open" })
      }

      press = setTimeout(() => {
        press = undefined
        send({ type: "talk" })
      }, DOUBLE_MS)
    },
    cancel() {
      if (grab?.moved) send({ type: "drop" })
      grab = undefined
    },
  }
}
