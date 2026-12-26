import { keepInside, type Area } from "../../plugins/rho-orb/src/throw"

// How far a new orb keeps from the corner.
const AIR = 24

/** Where the orb starts: where it was left, brought inside today's screen, or else the bottom right. */
export function seat(saved: unknown, screen: Area, size: number) {
  const place =
    typeof saved === "object" && saved !== null && "x" in saved && "y" in saved ? saved : { x: null, y: null }
  if (typeof place.x === "number" && typeof place.y === "number")
    return keepInside({ x: place.x, y: place.y }, screen, size)
  return { x: screen.x + screen.width - size - AIR, y: screen.y + screen.height - size - AIR }
}
