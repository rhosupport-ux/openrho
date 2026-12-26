import type { Area } from "./throw"

type Size = { readonly width: number; readonly height: number }

/** The bubble stands beside the orb, on the side with more room, and never leaves the screen. */
export function beside(orb: Area, bubble: Size, screen: Area) {
  const middle = orb.x + orb.width / 2
  const side: "left" | "right" = middle > screen.x + screen.width / 2 ? "left" : "right"
  const x = side === "left" ? orb.x - bubble.width : orb.x + orb.width
  const y = orb.y + (orb.height - bubble.height) / 2
  const within = (at: number, least: number, most: number) => Math.round(Math.max(least, Math.min(most, at)))

  return {
    side,
    x: within(x, screen.x, screen.x + screen.width - bubble.width),
    y: within(y, screen.y, screen.y + screen.height - bubble.height),
  }
}
