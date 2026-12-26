import { motion, prefersReduced, spring } from "../motion/motion.js"

const ARROW =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>'

/** How long the empty button stands before what is under it (Stop) shows. */
const AWAY_MS = 260

/**
 * Shows that Send was pressed, by the hand or by Enter: the button sinks and springs back, and its arrow leaves
 * upward. It starts at the press and waits for nothing the server says. It plays on a likeness of the button over the
 * page, since the first message of a chat takes its message box away with it.
 */
export function pressSend(button: HTMLElement | null | undefined, options?: { reduced?: boolean }) {
  if (!button || typeof button.animate !== "function" || prefersReduced(options)) return
  const at = button.getBoundingClientRect()

  if (!at.width) return
  const look = getComputedStyle(button)
  const likeness = document.createElement("div")

  likeness.className = "or-sent"
  likeness.setAttribute("aria-hidden", "true")
  likeness.innerHTML = ARROW
  Object.assign(likeness.style, {
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
    background: look.backgroundColor,
    color: look.color,
  })
  document.body.append(likeness)

  const { fill, instant } = motion.duration
  const bounce = spring("bouncy")

  likeness.animate([{ scale: 1 }, { scale: 0.86 }], { duration: fill, easing: "ease-out", fill: "forwards" })
  likeness.animate([{ scale: 0.86 }, { scale: 1 }], { ...bounce, delay: fill, fill: "forwards" })
  likeness.firstElementChild?.animate(
    [
      { translate: "0 0", easing: "ease-out" },
      { translate: "0 3px", offset: 0.25, easing: "cubic-bezier(0.4, 0, 1, 1)" },
      { translate: `0 -${at.height}px` },
    ],
    { duration: AWAY_MS, fill: "forwards" },
  )
  const gone = () => likeness.remove()
  likeness
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: instant, delay: AWAY_MS + instant, fill: "forwards" })
    .finished.then(gone, gone)
}
