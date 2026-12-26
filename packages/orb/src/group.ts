import type { Area } from "../../plugins/rho-orb/src/throw"

/** The orb's window. */
export const ORB = 120

/** How far right of the orb's window the bar's window begins: their see-through edges overlap. */
export const REACH = 108

type Size = { readonly width: number; readonly height: number }

/** Where the bar (or the chat it grows into) and the orb at its left end stand, both on the screen, on one floor. */
export function group(seat: { x: number; y: number }, screen: Area, bar: Size) {
  const within = (at: number, least: number, most: number) => Math.round(Math.max(least, Math.min(most, at)))
  const x = within(seat.x + REACH, screen.x + REACH, screen.x + screen.width - bar.width)
  const y = within(seat.y + ORB - bar.height, screen.y, screen.y + screen.height - bar.height)

  return {
    bar: { x, y, width: bar.width, height: bar.height },
    orb: { x: x - REACH, y: within(y + bar.height - ORB, screen.y, screen.y + screen.height - ORB) },
  }
}
