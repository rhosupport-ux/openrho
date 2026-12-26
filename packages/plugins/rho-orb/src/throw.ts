type Point = { x: number; y: number }

export type Area = Point & { width: number; height: number }

/** Keeps a box of `size` inside the area. */
export function keepInside(point: Point, area: Area, size: number): Point {
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - size, point.x))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - size, point.y))),
  }
}

const SPRING = 55

const DRAG = 5.5

const BOUNCE = -0.55

const FASTEST = 2400

/**
 * A thrown orb swings out and springs back to where it was let go, bouncing off the screen's edges. The numbers are the
 * approved orb's own. `step` moves it on by some seconds and says where it is, and when it has come to rest.
 */
export function createThrow(home: Point, velocity: Point, area: Area, size: number) {
  const cap = (value: number) => Math.max(-FASTEST, Math.min(FASTEST, value * 0.5))
  const axis = (speed: number, least: number, most: number) => ({ at: 0, speed: cap(speed), least, most })

  const axes = [
    axis(velocity.x, area.x - home.x, area.x + area.width - size - home.x),
    axis(velocity.y, area.y - home.y, area.y + area.height - size - home.y),
  ] as const

  return function step(seconds: number) {
    let left = Math.min(0.05, seconds)

    while (left > 1e-6) {
      const dt = Math.min(1 / 120, left)
      left -= dt
      axes.forEach((axis) => {
        axis.speed += (-SPRING * axis.at - DRAG * axis.speed) * dt
        axis.at += axis.speed * dt
        const inside = Math.max(axis.least, Math.min(axis.most, axis.at))

        if (inside === axis.at) return
        axis.at = inside
        axis.speed *= BOUNCE
      })
    }

    const [x, y] = axes
    const done = Math.hypot(x.at, y.at) < 0.5 && Math.hypot(x.speed, y.speed) < 6

    return { x: Math.round(home.x + (done ? 0 : x.at)), y: Math.round(home.y + (done ? 0 : y.at)), done }
  }
}
