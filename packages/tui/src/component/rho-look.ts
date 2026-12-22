import { RGBA } from "@opentui/core"
import { useTheme } from "../context/theme"

// rho's house colours (rhobear-design tokens), named as the CLI mockups name them. The theme's hue scales carry the
// mode-dependent ones; the accent fill and the state dots are the same in light and night terminals.
const fill = RGBA.fromHex("#6d5bd0")
const onAccent = RGBA.fromHex("#ffffff")
const dot = {
  on: RGBA.fromHex("#2fbf86"),
  wait: RGBA.fromHex("#e0a72e"),
  off: RGBA.fromHex("#d9606a"),
  ask: RGBA.fromHex("#3d8fd6"),
  idle: RGBA.fromHex("#9aa3bc"),
}

export type RhoState = "done" | "running" | "needs-you" | "failed" | "queued" | "denied" | "stopped"

export function useRhoLook() {
  const theme = useTheme()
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
    fill,
    onAccent,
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
          return { word: "Done", fg: this.green, dot: dot.on }
        case "running":
          return { word: "Running", fg: this.muted, dot: this.accent }
        case "needs-you":
          return { word: "Needs you", fg: this.blue, dot: dot.ask }
        case "failed":
          return { word: "Failed", fg: this.red, dot: dot.off }
        case "queued":
          return { word: "Queued", fg: this.amber, dot: dot.wait }
        case "denied":
          return { word: "Denied", fg: this.muted, dot: dot.idle }
        case "stopped":
          return { word: "Stopped", fg: this.muted, dot: dot.idle }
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
