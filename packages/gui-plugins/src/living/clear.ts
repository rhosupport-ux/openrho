import type { Backdrop } from "../../vendor/rho-backdrop/backdrop.js"

/**
 * Keeps the dots off the words that lie on the board: the engine is told where they are, again whenever they may have
 * moved. `words` picks them inside the canvas's parent. Returns what ends it.
 */
export function keepClear(canvas: HTMLCanvasElement, words: string, sky: Pick<Backdrop, "clear">) {
  const host = canvas.parentElement!
  const gone = new AbortController()
  let due = 0

  const measure = () => {
    due = 0
    const at = canvas.getBoundingClientRect()

    sky.clear(
      [...host.querySelectorAll(words)].flatMap((element) => {
        // The box of what is written: a paragraph is far wider than its words.
        const range = document.createRange()
        range.selectNodeContents(element)
        const box = range.getBoundingClientRect()

        if (!box.width || box.bottom <= at.top || box.top >= at.bottom) return []

        return [{ x: box.x - at.x, y: box.y - at.y, width: box.width, height: box.height }]
      }),
    )
  }

  const soon = () => {
    due ||= requestAnimationFrame(measure)
  }

  const size = new ResizeObserver(soon)
  const content = new MutationObserver(soon)

  size.observe(host)
  content.observe(host, { childList: true, characterData: true, subtree: true })

  for (const event of ["scroll", "load", "animationend", "transitionend"])
    host.addEventListener(event, soon, { capture: true, passive: true, signal: gone.signal })
  void document.fonts.ready.then(soon)
  soon()

  return () => {
    gone.abort()
    size.disconnect()
    content.disconnect()
    cancelAnimationFrame(due)
    due = -1
  }
}
