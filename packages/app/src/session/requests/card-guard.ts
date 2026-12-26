import { onCleanup } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"

// Keys typed closer together than this are one sentence, begun in the chat draft before the card came.
export const TYPING_PAUSE_MS = 800

// A card takes no answer this long after it comes up, nor this long after a letter.
export const SETTLE_MS = 700

export const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"])

// When a key was last pressed anywhere, so a card can tell whether it arrived while someone was typing.
let lastKeyAt = Number.NEGATIVE_INFINITY

document.addEventListener("keydown", () => (lastKeyAt = performance.now()), { capture: true, passive: true })

export const lastKey = () => lastKeyAt

const writes = (node: EventTarget | null) =>
  node instanceof HTMLElement && !!node.closest("input:not([type=checkbox], [type=radio]), textarea")

/**
 * A card that comes up in the message box's place gets the keys of the sentence under way there. It keeps the focus on
 * its own box, and a key presses only a control the person went to by Tab or by a click. Call it once the card stands;
 * what it returns starts over, for a card that shows its next question in place. `first` is where the first Tab goes.
 */
export function guardCard(box: HTMLElement, first?: HTMLElement) {
  let shown = 0
  let last = 0
  let midway = false
  let typed = Number.NEGATIVE_INFINITY
  let went: EventTarget | null = null
  // The focus that comes now is the person's: they pressed Tab or the mouse.
  let going = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const goes = () => {
    going = true
    clearTimeout(timer)
    timer = setTimeout(() => (going = false))
  }

  const letGo = () => {
    went = null
    box.focus({ preventScroll: true })
  }

  const stop = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const press = (event: KeyboardEvent) => {
    if (MODIFIER_KEYS.has(event.key)) return
    const now = performance.now()

    midway &&= now - last < TYPING_PAUSE_MS
    last = now

    const field = writes(event.target)
    const early = event.repeat || midway || now - shown < SETTLE_MS
    // What stands in a field goes with the Enter right behind it.
    const ready = !early && (field || now - typed >= SETTLE_MS)
    const enter = event.key === "Enter"

    if (event.key === "Tab") {
      if (early) return stop(event)
      goes()

      if (!first || event.shiftKey || event.target !== box) return
      stop(event)

      return first.focus()
    }

    if (event.key === "Escape") return ready ? undefined : stop(event)

    if (event.ctrlKey || event.metaKey || event.altKey) return enter && !ready ? stop(event) : undefined

    if (enter) return !ready || (!field && event.target !== went) ? stop(event) : undefined

    if (field) return

    if (event.key === " " && ready && event.target === went) return

    if (event.key.length !== 1) return
    typed = now
    stop(event)
    letGo()
  }

  box.tabIndex = -1
  box.style.outline = "none"
  makeEventListener(box, "keydown", press, { capture: true })
  makeEventListener(box, "pointerdown", () => ((midway = false), goes()), { capture: true })
  makeEventListener(box, "click", (event) => (performance.now() - shown < SETTLE_MS ? stop(event) : goes()), {
    capture: true,
  })
  makeEventListener(box, "focusin", (event) => {
    if (event.target === box || event.target === went || writes(event.target)) return

    if (!going) return letGo()
    went = event.target
  })
  onCleanup(() => clearTimeout(timer))

  const start = () => {
    shown = performance.now()
    last = lastKeyAt
    midway = shown - last < TYPING_PAUSE_MS
    const at = document.activeElement

    // Someone who types elsewhere, not in the message box this card replaces, is left alone.
    if (!writes(at) || at?.closest('[data-component="session-composer-dock"]')) letGo()
  }

  start()

  return start
}
