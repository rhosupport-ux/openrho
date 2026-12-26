import { createEffect, createSignal, on, onCleanup, Show, type JSX, type ParentProps } from "solid-js"
import { Portal } from "solid-js/web"
import { Glyph } from "../kit"
import "./box.css"

export type PopName = "agent" | "connectors" | "model" | "think" | "folder" | "branch" | "computer" | "full"

// A wish outlives a pill that is still to be drawn, and no longer than this.
const WISH_MS = 2000
const [wanted, setWanted] = createSignal<{ name: PopName; at: number }>()

/** Opens one of the message box's lists from the keyboard. */
export const openPop = (name: PopName) => {
  setWanted({ name, at: performance.now() })
}

const EDGE = 12

/**
 * A pill of the message box and the list above it. The list hangs in the window and not in the box, whose row scrolls
 * and clips. Arrow keys walk its rows, Escape closes it and gives the pill its focus back.
 */
export function PopPill(props: {
  name: PopName
  label: string
  pill: JSX.Element
  class?: string
  width: number
  menu: (close: () => void) => JSX.Element
  /** What the list shows may be old by now. */
  onOpen?: () => void
  /** Where the focus goes after a choice. */
  onClose?: () => void
}) {
  const [at, setAt] = createSignal<{ left: number; bottom: number; height: number }>()
  let pill: HTMLButtonElement | undefined
  let menu: HTMLDivElement | undefined

  const place = () => {
    if (!pill) return
    const rect = pill.getBoundingClientRect()
    const width = Math.min(props.width, window.innerWidth - EDGE * 2)
    const bottom = window.innerHeight - rect.top + 10

    setAt({
      left: Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE)),
      bottom,
      height: window.innerHeight - bottom - EDGE,
    })
  }

  const close = (focus: "pill" | "box" | "none" = "none") => {
    if (!at()) return
    setAt(undefined)

    if (focus === "pill") pill?.focus()

    if (focus === "box") props.onClose?.()
  }

  // The message box may still be on its way back from under a card: the list waits until its pill stands still.
  let waits = 0

  const placeWhenStill = () => {
    if (pill?.isConnected && !pill.closest("[data-moving]")) return place()
    waits = requestAnimationFrame(placeWhenStill)
  }

  onCleanup(() => cancelAnimationFrame(waits))

  createEffect(
    on(wanted, (ask) => {
      if (!ask) return
      cancelAnimationFrame(waits)

      if (ask.name !== props.name || performance.now() - ask.at > WISH_MS) return
      setWanted(undefined)
      placeWhenStill()
    }),
  )

  createEffect(() => {
    if (!at()) return

    const press = (event: PointerEvent) => {
      // SAFETY: a pointer event's target is a Node, whether or not it is an element.
      const target = event.target as Node

      if (!pill?.contains(target) && !menu?.contains(target)) close()
    }

    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        event.preventDefault()

        return close("pill")
      }

      const typing = document.activeElement instanceof HTMLInputElement && menu?.contains(document.activeElement)

      // A field that does something of its own with Enter keeps it.
      const picks =
        event.key === "Enter" && typing && !event.isComposing && !document.activeElement?.hasAttribute("data-own-enter")

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && !picks) return

      const rows = [...(menu?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") ?? [])].filter(
        (row) => !row.closest(".or-chips, .or-star"),
      )

      if (!rows.length) return
      event.preventDefault()

      // Enter after a search takes the first row it found.
      if (picks) return rows.find((row) => row.getAttribute("role") === "menuitemradio")?.click()
      // SAFETY: every row of this menu is an HTMLElement; -1 says the active element is outside it.
      const here = rows.indexOf(document.activeElement as HTMLElement)
      const next = event.key === "ArrowDown" ? here + 1 : here - 1
      rows[(next + rows.length) % rows.length]?.focus()
    }

    const moved = () => place()
    document.addEventListener("pointerdown", press, true)
    document.addEventListener("keydown", key, true)
    window.addEventListener("resize", moved)
    onCleanup(() => {
      document.removeEventListener("pointerdown", press, true)
      document.removeEventListener("keydown", key, true)
      window.removeEventListener("resize", moved)
    })
  })

  return (
    <>
      <button
        ref={pill}
        type="button"
        class={`or-pill ${props.class ?? ""}`}
        data-pop={props.name}
        aria-haspopup="menu"
        aria-expanded={!!at()}
        aria-label={props.label}
        // The box keeps its caret; a choice gives the focus back to it.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (at()) return close()
          props.onOpen?.()
          place()
        }}
      >
        {props.pill}
      </button>
      <Show when={at()}>
        {(where) => (
          <Portal mount={pill?.closest<HTMLElement>('[data-component="openrho-shell"]') ?? document.body}>
            <div
              ref={(element) => {
                menu = element
                // After it stands: the search field, else the chosen row.
                queueMicrotask(() =>
                  (element.querySelector<HTMLElement>("input, [aria-checked=true]") ?? element).focus(),
                )
              }}
              role="menu"
              tabIndex={-1}
              aria-label={props.label}
              class="rb-app or-pop"
              style={{
                left: `${where().left}px`,
                bottom: `${where().bottom}px`,
                width: `${props.width}px`,
                "max-height": `${Math.min(440, where().height)}px`,
              }}
            >
              {props.menu(() => close("box"))}
            </div>
          </Portal>
        )}
      </Show>
    </>
  )
}

export function PopLabel(props: ParentProps) {
  return <span class="rb-label">{props.children}</span>
}

/** One row of a list: a choice when `on` is given, else a way on. */
export function PopRow(props: {
  icon?: JSX.Element
  title: string
  detail?: JSX.Element
  on?: boolean
  end?: JSX.Element
  onPick: () => void
}) {
  return (
    <button
      type="button"
      class="rb-li"
      classList={{ "rb-on": props.on }}
      role={props.on === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={props.on}
      onClick={() => props.onPick()}
    >
      {props.icon}
      <span class="rb-grow">
        <b class="rb-ell">{props.title}</b>
        <Show when={props.detail}>
          <small class="rb-ell">{props.detail}</small>
        </Show>
      </span>
      <span class="or-end">
        {props.end}
        <Show when={props.on}>
          <Glyph name="check" small />
        </Show>
      </span>
    </button>
  )
}
