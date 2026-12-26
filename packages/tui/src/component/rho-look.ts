import { RGBA } from "@opentui/core"
import { useTheme, useThemes } from "../context/theme"
import { DEFAULT_THEME } from "../theme"
import { luminance } from "./home-watermark"

// rho's house colours (rhobear-design tokens), named as the CLI mockups name them. The theme's hue scales carry the
// mode-dependent ones; the state dots are the same in light and night terminals. They belong to
// the house theme only: every other theme fills with its own accent, and its dots keep the colour of their word where
// that colour still reads on the card.
const violet = RGBA.fromHex("#6d5bd0")
const white = RGBA.fromHex("#ffffff")
// What is pressed, and the person's own message: black by day; at night silver and graphite. An agent at work is ink,
// the orb silver.
const black = {
  light: { fill: RGBA.fromHex("#1d1d1f"), onAccent: white, own: RGBA.fromHex("#1d1d1f"), ownInk: white, work: RGBA.fromHex("#1d1d1f"), orb: RGBA.fromHex("#5d626b") },
  dark: {
    fill: RGBA.fromHex("#c6c8cd"),
    onAccent: RGBA.fromHex("#161618"),
    own: RGBA.fromHex("#313136"),
    ownInk: RGBA.fromHex("#f5f5f7"),
    work: RGBA.fromHex("#f5f5f7"),
    orb: RGBA.fromHex("#c6c8cd"),
  },
}
const dot = {
  on: RGBA.fromHex("#2fbf86"),
  wait: RGBA.fromHex("#e0a72e"),
  off: RGBA.fromHex("#d9606a"),
  ask: RGBA.fromHex("#3d8fd6"),
  idle: RGBA.fromHex("#9aa3bc"),
}

export type RhoState = "done" | "running" | "needs-you" | "failed" | "queued" | "denied" | "stopped"

/** Black or white, whichever reads better on this colour. */
function onFill(color: RGBA) {
  return luminance(color) > 0.179 ? RGBA.fromHex("#000000") : white
}

/** WCAG contrast between two colours. */
function contrast(a: RGBA, b: RGBA) {
  const first = luminance(a)
  const second = luminance(b)

  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

export function useRhoLook() {
  const theme = useTheme()
  const themes = useThemes()
  const isBlack = () => themes.selected === DEFAULT_THEME
  const house = () => isBlack() || themes.selected === "violet"
  // A dot is a cue on its own: keep the word's colour only when it still reads on the card.
  const stateDot = (fg: RGBA, houseDot: RGBA, fallback = houseDot) =>
    house() ? houseDot : contrast(fg, theme.hue.neutral[700]) >= 2 ? fg : fallback
  return {
    get ground() {
      return theme.hue.neutral[900]
    },
    get card() {
      return theme.hue.neutral[700]
    },
    get press() {
      return theme.hue.neutral[600]
    },
    get ink() {
      return theme.hue.neutral[100]
    },
    get muted() {
      return theme.hue.neutral[300]
    },
    get accent() {
      return theme.hue.accent[400]
    },
    get accentSoft() {
      return theme.hue.accent[600]
    },
    // A theme's accent is the bubble and the selection only while both still stand out from the page and the card.
    get fill() {
      if (isBlack()) return black[themes.mode()].fill
      if (house()) return violet
      return contrast(this.accent, this.ground) >= 1.5 && contrast(this.accent, this.card) >= 1.5
        ? this.accent
        : black[themes.mode()].fill
    },
    get onAccent() {
      if (isBlack()) return black[themes.mode()].onAccent
      return house() ? white : onFill(this.fill)
    },
    /** The person's own message. */
    get own() {
      return isBlack() ? black[themes.mode()].own : this.fill
    },
    get ownInk() {
      return isBlack() ? black[themes.mode()].ownInk : this.onAccent
    },
    /** An agent at work: ink in Black, the theme's accent otherwise. */
    get work() {
      return isBlack() ? black[themes.mode()].work : this.accent
    },
    get orb() {
      return isBlack() ? black[themes.mode()].orb : theme.hue.accent[500]
    },
    get green() {
      return theme.text.feedback.success.base
    },
    get red() {
      return theme.text.feedback.error.base
    },
    get blue() {
      return theme.text.feedback.info.base
    },
    get amber() {
      return theme.text.feedback.warning.base
    },
    get addedBg() {
      return theme.diff.background.added
    },
    get removedBg() {
      return theme.diff.background.removed
    },
    /** The state word and its dot colour, as the app's action rows show them. */
    state(state: RhoState) {
      switch (state) {
        case "done":
          return { word: "Done", fg: this.green, dot: stateDot(this.green, dot.on) }
        case "running":
          return { word: "Running", fg: this.muted, dot: stateDot(this.work, this.work, black[themes.mode()].work) }
        case "needs-you":
          return { word: "Needs you", fg: this.blue, dot: stateDot(this.blue, dot.ask) }
        case "failed":
          return { word: "Failed", fg: this.red, dot: stateDot(this.red, dot.off) }
        case "queued":
          return { word: "Queued", fg: this.amber, dot: stateDot(this.amber, dot.wait) }
        case "denied":
          return { word: "Denied", fg: this.muted, dot: stateDot(this.muted, dot.idle) }
        case "stopped":
          return { word: "Stopped", fg: this.muted, dot: stateDot(this.muted, dot.idle) }
      }
    },
  }
}

/** The RHOBEAR provider carries its balance in its name ("RHOBEAR · $18.42 left"): split it for the composer and
 *  the footer, which show "RHOBEAR" and "$18.42 credit". With a plan it is "RHOBEAR · 2,950 plan credits left". */
export function rhoProviderName(name: string) {
  const plan = /^(.*?) · ([\d,]+) plan credits left$/.exec(name)
  if (plan) return { name: plan[1]!, credit: `${plan[2]} plan credits` }
  const match = /^(.*?) · \$(\d+(?:\.\d+)?) left$/.exec(name)
  return match ? { name: match[1]!, credit: `$${match[2]} credit` } : { name, credit: undefined }
}

// rho's transcript defaults (a setting still wins): every action is its own card row, as in the CLI mockups, instead
// of upstream's low detail with reads and searches folded into one exploration group.
export const rhoVerbosity = "medium" as const
export const rhoGrouping = "none" as const
