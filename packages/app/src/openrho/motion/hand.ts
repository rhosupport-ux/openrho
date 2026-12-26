/**
 * How something of ours answers the hand: one soft spring between 0 (left alone) and 1 (under the hand). It always
 * starts from where it is and how fast it is going, so leaving in a hurry settles instead of cutting.
 */
export type Hand = { readonly value: number; readonly speed: number }

export const AT_REST: Hand = { value: 0, speed: 0 }

// --rb-motion-spring-soft: stiffness 216, damping 20.6, a few percent past and settled in under half a second.
const STIFFNESS = 216
const DAMPING = 20.6
const STEP = 1 / 240

export function stepHand(from: Hand, over: boolean, seconds: number): Hand {
  const target = over ? 1 : 0
  let { value, speed } = from

  // A window that was hidden comes back with one long frame: no more than a tenth of a second of it counts.
  for (let left = Math.min(seconds, 0.1); left > 0; left -= STEP) {
    const dt = Math.min(left, STEP)
    speed += (STIFFNESS * (target - value) - DAMPING * speed) * dt
    value += speed * dt
  }

  return Math.abs(target - value) < 0.001 && Math.abs(speed) < 0.01 ? { value: target, speed: 0 } : { value, speed }
}

/** Runs the spring on the screen's frames only while it moves. Does nothing for people who asked for less motion. */
export function createHand(apply: (value: number) => void) {
  const still = matchMedia("(prefers-reduced-motion: reduce)")
  let hand = AT_REST
  let over = false
  let frame = 0
  let last = 0

  const step = (now: number) => {
    hand = stepHand(hand, over, (now - last) / 1000)
    last = now
    apply(hand.value)
    frame = hand.speed === 0 && hand.value === Number(over) ? 0 : requestAnimationFrame(step)
  }

  return {
    set(next: boolean) {
      if (next === over || still.matches) return
      over = next

      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(step)
    },
    destroy() {
      cancelAnimationFrame(frame)
    },
  }
}

/** The orb under the hand: a little bigger, its own motion a good deal slower. */
export const handScale = (value: number) => 1 + 0.06 * value
export const handPace = (value: number) => 1 - 0.4 * Math.min(1, Math.max(0, value))
