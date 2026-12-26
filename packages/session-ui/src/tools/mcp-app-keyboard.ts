import { makeEventListener } from "@solid-primitives/event-listener"
import { Option, Schema } from "effect"
import { createSignal, onCleanup, onMount } from "solid-js"

/** How long a panel must have stood still before a press on it counts, in milliseconds. */
const STILL_MS = 700

/** How often a panel's place, and who has the keyboard, are looked at, in milliseconds. */
const LOOK_MS = 100

/** How long after a click in the panel its page may open the link of that click, in milliseconds. */
const LINK_MS = 1_000

const COVER = '[data-slot="mcp-app-cover"]'

/** How late a panel may say that the keyboard came, of a time before its cover was back. */
const LATE_MS = 100

/**
 * The panel the person has open for keys, if any. While there is one, no other panel is on the page at all, so none can
 * take its keyboard: not by its own page, not from a frame it made, and not for moments too short to see.
 */
const [holder, setHolder] = createSignal<symbol>()

/** Whether the keys are with another panel than this one, which then is not on the page. */
export const keysElsewhere = (panel: symbol) => holder() !== undefined && holder() !== panel

/** The keyboard into a frame. The page goes on taking a frame for the active one after another frame took over. */
const give = (frame: HTMLIFrameElement) => {
  frame.blur()
  frame.focus({ preventScroll: true })
}

/**
 * Goes before everything the server sent, so it runs first in the panel's page: it tells the app what nothing outside
 * the frame can see, which is a click, Esc, and the keyboard coming in. The page cannot tell of a click in its place: an
 * event it makes itself is not `isTrusted`, and `secret` is gone from the page before the server's first script. What it
 * uses it keeps from before that script, which may replace it.
 *
 * When the keyboard left, the browser forgets which field had it here, so this puts it back in that field.
 *
 * It also takes WebRTC out of the page, which can reach the home network past the policy. A frame the page makes itself
 * still has it, so this is no wall: the person's yes before a panel runs is (mcp-app-yes.ts).
 */
export const panelTeller = (secret: string) =>
  `<script>(() => {
"use strict"
const tell = parent.postMessage.bind(parent)
const { apply } = Reflect
const key = Object.getOwnPropertyDescriptor(KeyboardEvent.prototype, "key").get
const say = (panel) => tell({ secret: ${JSON.stringify(secret)}, panel }, "*")
addEventListener("click", (event) => { if (event.isTrusted) say("click") }, true)
addEventListener("keydown", (event) => { if (event.isTrusted && apply(key, event, []) === "Escape") say("leave") }, true)
let field
addEventListener("focus", (event) => {
  if (!event.isTrusted) return
  say("keyboard")
  if (event.target !== window) field = event.target
  else if (document.activeElement === document.body && field?.isConnected) field.focus()
}, true)
delete globalThis.RTCPeerConnection
delete globalThis.webkitRTCPeerConnection
document.currentScript.remove()
})()</script>`

const decodeTold = Schema.decodeUnknownOption(
  Schema.Struct({ secret: Schema.String, panel: Schema.Literals(["click", "leave", "keyboard"]) }),
)

/**
 * Keeps the keyboard with the person. A panel's page can call `focus()` at any time, also between two letters of a
 * sentence meant for the message box; no attribute of the frame stops it (`inert` does not), and from out here it looks
 * the same as a click in the frame. So a cover of ours lies over the panel, and there are two ways in, both on that cover
 * and once the panel has stood still: a press, down and up on it, or Enter after Tab came to it. A panel that has the
 * keyboard while it is covered took it, and is reported as `stolen`. Esc or a press outside puts the cover back.
 *
 * One panel could take the keyboard from another, and nothing of ours sees that where the person's field stands in a
 * frame inside the open one. So while a panel is open the others are not on the page (`keysElsewhere`), and each starts
 * anew when it is left.
 *
 * What is typed while the panel opens goes nowhere, until it is on the screen that the panel has the keyboard.
 */
export function guardKeyboard(input: {
  /** Which panel this is, for `keysElsewhere`. */
  readonly panel: symbol
  readonly secret: string
  readonly frame: () => HTMLIFrameElement | undefined
  readonly cover: () => HTMLElement | undefined
  readonly stolen: (back: () => void) => void
}) {
  const [state, setState] = createSignal<"covered" | "opening" | "open">("covered")
  let last: Element | null = null
  let arrived = 0
  let place: DOMRect | undefined
  let since = performance.now()
  let down = false
  let clicked = -LINK_MS
  let closed = -LATE_MS

  const inside = () => document.activeElement !== null && document.activeElement === input.frame()

  // A panel that comes up, grows or slides under a hand that was already pressing is not what the person meant.
  const still = () => {
    const now = input.frame()?.getBoundingClientRect()

    const same =
      now !== undefined &&
      place !== undefined &&
      (["x", "y", "width", "height"] as const).every((side) => Math.abs(now[side] - place![side]) < 1)

    if (!same) since = performance.now()

    place = now

    return same && performance.now() - since >= STILL_MS
  }

  const back = () => {
    if (last instanceof HTMLElement && last.isConnected) return last.focus({ preventScroll: true })
    window.focus()
  }

  // The keyboard goes back to where the person was before, which is never a cover or another panel.
  const remember = () => {
    const now = document.activeElement

    if (now instanceof HTMLIFrameElement || now?.matches(COVER)) return
    last = now
  }

  const open = () => {
    setState("opening")
    // The others leave the page before the keyboard goes in.
    setHolder(() => input.panel)
    // The second frame comes after the first one was painted.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const frame = input.frame()

        if (state() !== "opening" || !frame) return
        setState("open")
        give(frame)
      }),
    )
  }

  const close = () => {
    if (state() === "covered") return
    setState("covered")
    closed = performance.now()

    // Before anything else looks: what stays in a covered panel is taken for stolen.
    if (inside()) input.frame()?.blur()

    if (holder() === input.panel) setHolder(undefined)
  }

  const take = () => {
    if (state() === "open") return
    input.stolen(back)
  }

  const look = () => {
    if (inside()) return take()

    if (state() === "opening" && (document.activeElement === document.body || document.activeElement === input.cover()))
      return

    // The keyboard is elsewhere in the page. In another panel it may be stolen, and then it comes back here.
    if (!(document.activeElement instanceof HTMLIFrameElement)) close()
  }

  makeEventListener(window, "message", (event) => {
    if (event.source !== input.frame()?.contentWindow) return
    const told = Option.getOrUndefined(decodeTold(event.data))

    if (told?.secret !== input.secret) return

    if (told.panel === "keyboard") {
      // Told a moment late, it may be of the time before the cover came back.
      if (inside() || performance.now() - closed > LATE_MS) take()

      return
    }

    if (state() !== "open") return

    if (told.panel === "click") {
      clicked = performance.now()

      return
    }

    close()
    back()
  })
  makeEventListener(
    window,
    "pointerdown",
    (event) => {
      down = false

      if (event.target !== input.frame() && event.target !== input.cover()) close()
    },
    { capture: true },
  )
  makeEventListener(
    window,
    "keydown",
    (event) => {
      if (state() !== "opening") return
      event.preventDefault()
      event.stopImmediatePropagation()

      if (event.key !== "Escape") return
      close()
      back()
    },
    { capture: true },
  )
  makeEventListener(window, "focusin", (event) => {
    if (event.target === input.cover()) arrived = performance.now()
    remember()
    look()
  })
  makeEventListener(window, "blur", look)
  remember()
  onMount(() => {
    // Nothing tells of a panel that takes the keyboard while another one or another window has it, nor of a move.
    const timer = setInterval(() => {
      still()
      look()
    }, LOOK_MS)

    onCleanup(() => clearInterval(timer))
  })
  onCleanup(close)

  return {
    /** The cover is off: the person's hand and keyboard reach the panel. */
    open: () => state() === "open",
    /** The panel has the keyboard, or gets it as soon as that is on the screen. */
    shown: () => state() !== "covered",
    /** On the cover: the press down. */
    down: (event: PointerEvent) => {
      down = event.isTrusted && still()
    },
    /** On the cover: the press is up again, on the cover too. */
    click: (event: MouseEvent) => {
      if (!event.isTrusted || !down || !still() || state() !== "covered") return
      down = false
      open()
    },
    /** On the cover: Enter, once the person can have seen that Tab came here. No other key opens. */
    key: (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat || !event.isTrusted || event.isComposing) return
      event.preventDefault()

      if (still() && performance.now() - arrived >= STILL_MS && state() === "covered") open()
    },
    /** Whether the person has just clicked in the panel itself. A click counts once. */
    clicked: () => {
      const just = state() === "open" && performance.now() - clicked < LINK_MS

      clicked = -LINK_MS

      return just
    },
  }
}
