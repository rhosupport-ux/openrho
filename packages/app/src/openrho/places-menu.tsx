import { Popover } from "@kobalte/core/popover"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createSignal, Show } from "solid-js"
import { SearchList } from "@openrho/ui/search-list"
import { useLanguage } from "@/runtime/i18n/language"
import { onEmptySpace } from "./empty-space"
import { Glyph } from "./kit"
import { findPlaces } from "./places"
import type { OpenRhoPlace } from "./use-places"
import "./places-menu.css"

export function PlaceSign(props: { place: OpenRhoPlace }) {
  return (
    <Show
      when={props.place.sign}
      fallback={
        <span class="rb-ic openrho-place-glyph" aria-hidden="true">
          <Glyph name="terminal" />
        </span>
      }
    >
      {(sign) => <img src={sign()} alt="" class="rb-ic" />}
    </Show>
  )
}

/** One place as a row of the side bar. */
export function PlaceRow(props: { place: OpenRhoPlace }) {
  return (
    <button
      type="button"
      class="rb-nv"
      classList={{ "rb-on": props.place.current() }}
      aria-current={props.place.current() ? "page" : undefined}
      onClick={() => props.place.open()}
    >
      <PlaceSign place={props.place} />
      <span>{props.place.name}</span>
    </button>
  )
}

/**
 * All places behind one button, with a search. A right click on empty space in the window opens the same list where
 * the pointer is; on words, links, fields and chats the menu they had stays.
 */
export function OpenRhoPlacesMenu(props: { places: readonly OpenRhoPlace[] }) {
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal("")
  // Where a right click asked for it; without one it hangs under its button.
  const [point, setPoint] = createSignal<{ x: number; y: number }>()
  let button: HTMLButtonElement | undefined
  let before: Element | null = null

  const app = () => button?.closest<HTMLElement>(".rb-app") ?? document.body
  const waiting = () => props.places.reduce((sum, place) => sum + (place.waits ? (place.count() ?? 0) : 0), 0)

  const show = (at?: { x: number; y: number }) => {
    before = document.activeElement
    setQuery("")
    setPoint(at)
    setOpen(true)
  }

  // On the window, after everything in the page had its turn at the click.
  makeEventListener(window, "contextmenu", (event) => {
    if (!(event.target instanceof Node) || !app().contains(event.target) || !onEmptySpace(event)) return
    event.preventDefault()
    show({ x: event.clientX, y: event.clientY })
  })

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => (next ? show() : setOpen(false))}
      placement="bottom-start"
      gutter={point() ? 0 : 6}
      getAnchorRect={(anchor) => {
        const at = point()

        return at ? { ...at, width: 0, height: 0 } : anchor?.getBoundingClientRect()
      }}
    >
      <Popover.Trigger
        ref={button}
        type="button"
        class="rb-nv openrho-places-button"
        data-open={open() && !point() ? "" : undefined}
      >
        <Glyph name="grid" />
        <span>{language.t("openrho.places")}</span>
        <Show when={waiting()}>{(count) => <small class="openrho-places-count">{count()}</small>}</Show>
      </Popover.Trigger>
      <Popover.Portal mount={app()}>
        <Popover.Content
          class="openrho-places-menu"
          aria-label={language.t("openrho.places")}
          data-floating-overlay=""
          onCloseAutoFocus={(event) => {
            if (!point() || !(before instanceof HTMLElement)) return
            event.preventDefault()
            before.focus({ preventScroll: true })
          }}
        >
          <SearchList
            query={query()}
            onQuery={setQuery}
            placeholder={language.t("openrho.places.find")}
            label={language.t("openrho.places")}
            items={findPlaces(props.places, query())}
            key={(place) => place.id}
            section={(place) => (place.id === "front" ? "front" : place.id.startsWith("room:") ? "rooms" : "")}
            empty={language.t("palette.empty")}
            topFade={false}
            onClose={() => setOpen(false)}
            onSelect={(place) => {
              setOpen(false)
              place.open()
            }}
          >
            {(place, row) => (
              <div {...row} aria-current={place().current() ? "page" : undefined}>
                <PlaceSign place={place()} />
                <span class="openrho-places-name">{place().name}</span>
                <Show when={place().count()}>{(count) => <small>{count()}</small>}</Show>
              </div>
            )}
          </SearchList>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  )
}
