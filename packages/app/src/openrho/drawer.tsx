import { makeEventListener } from "@solid-primitives/event-listener"
import { createEffect, createSignal, on, Show, type Accessor } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"

/** What stands over the page for a moment and takes Escape first. A drawer that was closed stays in the page, marked so. */
const OVER = ["dialog", "alertdialog", "menu"].map((role) => `[role="${role}"]:not([data-closed])`).join()

export const somethingOver = () => !!document.querySelector(OVER)

/** Whether the side bar of a narrow window is out. A window wide enough for it never has a drawer. */
export function createDrawer(narrow: Accessor<boolean>) {
  const [out, setOut] = createSignal(false)
  const open = () => narrow() && out()
  createEffect(on(narrow, () => setOut(false), { defer: true }))

  return { narrow, open, show: () => setOut(true), close: () => setOut(false) }
}

export type Drawer = ReturnType<typeof createDrawer>

/** The button that brings the side bar out, and the shade that puts it away again. */
export function DrawerButton(props: { drawer: Drawer }) {
  const language = useLanguage()
  let button: HTMLButtonElement | undefined

  const side = () => button?.parentElement?.querySelector<HTMLElement>('[data-component="openrho-sidebar"]')

  createEffect(
    on(
      () => props.drawer.open(),
      (open) => {
        // After the paint, as what is inert until then takes no focus.
        requestAnimationFrame(() => {
          if (open) return side()?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
          const at = document.activeElement

          // Only what the closing left without a place comes back here; a chat that opened keeps its own focus.
          if (at === document.body || side()?.contains(at)) button?.focus({ preventScroll: true })
        })
      },
      { defer: true },
    ),
  )

  makeEventListener(window, "keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || !props.drawer.open() || somethingOver()) return
    event.preventDefault()
    props.drawer.close()
  })

  return (
    <>
      <button
        type="button"
        ref={button}
        class="rb-iconbtn rb-clear openrho-menu"
        aria-label={language.t("openrho.menu")}
        aria-expanded={props.drawer.open()}
        inert={props.drawer.open() || undefined}
        onClick={props.drawer.show}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <Show when={props.drawer.open()}>
        <button
          type="button"
          class="openrho-shade"
          tabindex={-1}
          aria-label={language.t("common.close")}
          onClick={props.drawer.close}
        />
      </Show>
    </>
  )
}
