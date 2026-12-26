import { batch, createEffect, createMemo, createResource, For, on, onCleanup, onMount, Show, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import deskrho from "../brand/rb-sign-deskrho.svg"
import "../../../vendor/rhobear-design/motion/motion.css"
import { Logo } from "../logo"
import { readPrices } from "../model-prices"
import { useOffers } from "../offers"
import type { Panel } from "../panel-model"
import { Button, Find, Page } from "../kit"
import { useT } from "../use-t"
import { frontCards, type FrontCard, type FrontMark } from "./front-data"
import type { Thing } from "./tabs"
import { dealState, transition, type DealEvent, type DealState } from "./front-machine"
import imaginePicture from "./pictures/imagine.webp"
import dragon from "./pictures/shaperho.webp"
import "./front.css"
import { productMark } from "../brand/product-marks"

const PRODUCTS = new Map([
  ["gorho", productMark("gorho")],
  ["demorho", productMark("demorho")],
  ["imagine", productMark("imagine")],
  ["voice", productMark("voice")],
  ["search", productMark("search")],
  ["shaperho", productMark("shaperho")],
  ["vision", productMark("vision")],
  ["servers", productMark("servers")],
  ["driverho", productMark("driverho")],
  ["deskrho", deskrho],
  ["reviews", productMark("reviews")],
])

const PHOTOS = new Map([
  ["imagine", imaginePicture],
  ["shaperho", dragon],
])

const BELT_SPEED = 0.018

function Mark(props: { mark: FrontMark }) {
  if (props.mark.type === "big")
    return (
      <span class="or-market-big">
        {props.mark.name}
        <small>{props.mark.note}</small>
      </span>
    )

  if (props.mark.type === "logo") return <Logo name={props.mark.name} big />
  const photo = PHOTOS.get(props.mark.id)

  return (
    <Show when={photo} fallback={<img class="or-market-product" src={PRODUCTS.get(props.mark.id)} alt="" />}>
      {(src) => <img class="or-market-photo" src={src()} alt="" draggable={false} />}
    </Show>
  )
}

function FrontFace(props: {
  card: FrontCard
  turned: boolean
  label: string
  ref: (element: HTMLButtonElement) => void
  turn: () => void
}) {
  return (
    <button
      ref={props.ref}
      type="button"
      class="or-market-card or-market-front-card"
      aria-label={props.label}
      aria-describedby={`market-${props.card.id}-words`}
      aria-pressed={props.turned}
      tabindex={props.turned ? -1 : 0}
      inert={props.turned || undefined}
      onClick={props.turn}
    >
      <span class="or-market-picture">
        <Mark mark={props.card.mark} />
      </span>
      <span class="or-market-words" id={`market-${props.card.id}-words`}>
        <b>{props.card.name}</b>
        <span>{props.card.detail}</span>
        <Show when={props.card.price}>
          <small class="or-num">{props.card.price}</small>
        </Show>
      </span>
    </button>
  )
}

function BackFace(props: {
  card: FrontCard
  turned: boolean
  label: string
  ref: (element: HTMLButtonElement) => void
  open: () => void
}) {
  return (
    <button
      ref={props.ref}
      type="button"
      class="or-market-card or-market-back-card"
      aria-label={props.label}
      aria-describedby={`market-${props.card.id}-words`}
      tabindex={props.turned ? 0 : -1}
      inert={!props.turned || undefined}
      onClick={props.open}
    >
      <small>{props.card.name}</small>
      <Show when={props.card.price}>
        <b class="or-market-back-price or-num">{props.card.price}</b>
      </Show>
      <span>{props.card.detail}</span>
      <span class="rb-btn rb-primary">{props.card.action.label}</span>
    </button>
  )
}

/** Marketplace > Everything: the drawing's shop window, fed by the same live lists as the tabs. */
export function MarketFront(props: {
  header: JSX.Element
  navigate: (panel: Panel) => void
  open: (item: Thing) => void
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const [models] = createResource(() => readPrices(platform.fetch ?? fetch))
  const [offers] = useOffers()
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")

  const [view, setView] = createStore<{
    deal: DealState
    query: string
    turned?: string
    still: boolean
    awake: boolean
  }>({
    deal: dealState(),
    query: "",
    still: reduced.matches,
    awake: true,
  })

  let deck: HTMLDivElement | undefined
  let slots: HTMLElement[] = []
  let frame = 0
  let last = 0
  let turn = 0
  let seen = true
  let width = 0
  let cardWidth = 0
  const lean = { x: 0, y: 0, wantX: 0, wantY: 0 }
  const fronts = new Map<string, HTMLButtonElement>()
  const backs = new Map<string, HTMLButtonElement>()

  const modelList = () => {
    const loaded = models.state === "ready" || models.state === "refreshing"

    return loaded && !models.error ? models.latest : undefined
  }

  const serverList = () => {
    const loaded = offers.state === "ready" || offers.state === "refreshing"

    return loaded && !offers.error ? offers.latest : undefined
  }

  const cards = createMemo(() =>
    frontCards({ t, models: modelList(), servers: serverList(), locale: language.intl(), query: view.query }),
  )

  // `frontCards` already keeps only what the query reaches, on the card and on the thing's own page.
  const shown = cards

  const mode = () => (view.still || view.query.trim() ? "grid" : "float")
  const send = (event: DealEvent) => setView("deal", (state) => transition(state, event))

  const place = (time: number) => {
    if (!deck || mode() !== "float") return
    const belt = Math.max(cardWidth * 0.62 * slots.length, width + cardWidth * 2)

    if (!belt || !slots.length) return
    const active = document.activeElement
    const turned = view.turned
    let nearest: HTMLElement | undefined
    let nearestDistance = Infinity
    slots.forEach((slot, index) => {
      const behind = index % 2
      const gap = belt / slots.length
      const speed = behind ? 0.8 : 1
      const raw = (index * gap + turn * speed) % belt
      const x = (raw < 0 ? raw + belt : raw) - belt / 2
      const bob = Math.sin(time / 2600 + index * 1.7) * 7
      const far = Math.abs(x) > width / 2 + cardWidth * 1.5

      if (far && slot.dataset.far === "true") return
      slot.dataset.far = far ? "true" : undefined

      if (Math.abs(x) < nearestDistance) {
        nearest = slot
        nearestDistance = Math.abs(x)
      }

      const focused = turned === slot.dataset.id || slot.contains(active)
      const y = (behind ? -20 : 16) + bob + lean.y * (behind ? -3 : -8)
      const transform = `translate3d(${Math.round(x + lean.x * (behind ? -4 : -12))}px, ${Math.round(focused ? y - 8 : y)}px, 0) scale(${behind ? 0.84 : 1})`

      if (slot.style.transform !== transform) slot.style.transform = transform
      const z = focused ? "9" : behind ? "1" : "3"

      if (slot.style.zIndex !== z) slot.style.zIndex = z
    })

    if (nearest && turned !== nearest.dataset.id && !nearest.contains(active)) nearest.style.zIndex = "4"
  }

  const refresh = () => {
    if (!deck) return
    slots = Array.from(deck.querySelectorAll<HTMLElement>(".or-market-slot"))
    width = deck.clientWidth
    cardWidth = slots[0]?.offsetWidth ?? 0

    if (mode() !== "float") {
      slots.forEach((slot) => {
        slot.style.transform = ""
        slot.style.zIndex = ""
        slot.style.opacity = "1"
      })

      return
    }

    place(performance.now())
    const box = deck.getBoundingClientRect()
    const rectangles = slots.map((slot) => slot.getBoundingClientRect())
    let visible = 0
    slots.forEach((slot, index) => {
      const rect = rectangles[index]
      const show = rect.right > box.left && rect.left < box.right && rect.bottom > 0 && rect.top < innerHeight
      const order = show ? visible++ : 0
      slot.dataset.skipDeal = show ? undefined : "true"
      slot.style.opacity = "1"
      slot.style.setProperty("--deal-order", String(order))
      slot.style.setProperty("--deal-x", `${box.left + box.width / 2 - rect.left - rect.width / 2}px`)
      slot.style.setProperty("--deal-y", `${box.top - rect.top}px`)
    })
    deck.style.setProperty("--deal-count", String(visible))
  }

  const wake = () => {
    const awake = seen && !document.hidden && document.hasFocus()

    if (view.awake !== awake) setView("awake", awake)

    if (!awake || view.still || view.query.trim() || frame) return
    last = 0
    frame = requestAnimationFrame(draw)
  }

  const draw = (time: number) => {
    frame = 0
    const elapsed = Math.min(50, time - (last || time))
    last = time
    lean.x += (lean.wantX - lean.x) * 0.08
    lean.y += (lean.wantY - lean.y) * 0.08

    if (!view.turned && !deck?.matches(":hover") && !deck?.contains(document.activeElement))
      turn -= BELT_SPEED * elapsed
    place(time)

    if (view.awake && !view.still && !view.query.trim()) frame = requestAnimationFrame(draw)
  }

  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }

  const centre = (id: string) => {
    const index = slots.findIndex((slot) => slot.dataset.id === id)

    if (index < 0 || mode() !== "float") return
    const behind = index % 2 ? 0.8 : 1
    const belt = Math.max(cardWidth * 0.62 * slots.length, width + cardWidth * 2)
    turn = (belt / 2 - index * (belt / slots.length)) / behind
    place(performance.now())
  }

  const flip = (card: FrontCard) => {
    setView("turned", card.id)
    centre(card.id)
    queueMicrotask(() => backs.get(card.id)?.focus({ preventScroll: true }))
  }

  const open = (card: FrontCard) => {
    if (card.action.thing) return props.open(card.action.thing)

    if (card.action.external) return void platform.openExternal(card.action.external)

    if (card.action.panel) props.navigate(card.action.panel)
  }

  const clear = () => {
    batch(() => {
      setView("query", "")
      setView("turned", undefined)
      send({ type: "cancel" })
    })
    queueMicrotask(() => {
      refresh()
      wake()
    })
  }

  onMount(() => {
    refresh()
    centre("own-imagine")
    send({ type: "deal", still: view.still })
    wake()
    const resize = new ResizeObserver(refresh)

    const intersection = new IntersectionObserver((entries) => {
      seen = entries.at(-1)?.isIntersecting ?? true

      if (seen) wake()
      else {
        setView("awake", false)
        stop()
      }
    })

    const focus = () => wake()

    const blur = () => {
      setView("awake", false)
      stop()
    }

    const motion = (event: MediaQueryListEvent) => {
      batch(() => {
        setView("still", event.matches)
        setView("turned", undefined)
        send({ type: "cancel" })
      })

      if (event.matches) stop()
      queueMicrotask(() => {
        refresh()
        wake()
      })
    }

    resize.observe(deck!)
    intersection.observe(deck!)
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("focus", focus)
    window.addEventListener("blur", blur)
    reduced.addEventListener("change", motion)
    createEffect(
      on(
        () =>
          shown()
            .map((card) => card.id)
            .join("\n"),
        () => {
          if (view.turned && !shown().some((card) => card.id === view.turned)) setView("turned", undefined)
          queueMicrotask(() => {
            refresh()

            if (mode() === "float") centre(view.turned ?? "own-imagine")
          })
        },
      ),
    )
    onCleanup(() => {
      send({ type: "dispose" })
      stop()
      resize.disconnect()
      intersection.disconnect()
      document.removeEventListener("visibilitychange", wake)
      window.removeEventListener("focus", focus)
      window.removeEventListener("blur", blur)
      reduced.removeEventListener("change", motion)
    })
  })

  return (
    <Page wide>
      <div class="or-market-head">
        <h2>{t("openrho.market.front.title")}</h2>
        <p>{t("openrho.market.front.lead")}</p>
      </div>
      <Find
        label={t("openrho.market.front.find")}
        value={view.query}
        onInput={(query) => {
          batch(() => {
            setView("query", query)
            setView("turned", undefined)
            send({ type: "cancel" })
          })

          if (query.trim()) stop()
          else wake()
          queueMicrotask(refresh)
        }}
      />
      {props.header}
      <Show
        when={shown().length}
        fallback={
          <div class="or-market-empty" role="status">
            <h3>{t("openrho.market.front.empty")}</h3>
            <p>{t("openrho.market.front.emptyHint")}</p>
            <Button small onClick={clear}>
              {t("openrho.market.front.clear")}
            </Button>
          </div>
        }
      >
        <div
          ref={deck}
          class="or-market-deck"
          data-mode={mode()}
          data-dealing={view.deal.type === "dealing"}
          data-awake={view.awake}
          data-focus-scope
          role="group"
          aria-label={t("openrho.market.everything")}
          onPointerMove={(event) => {
            if (view.still || mode() !== "float") return
            const rect = deck!.getBoundingClientRect()
            lean.wantX = ((event.clientX - rect.left) / rect.width) * 2 - 1
            lean.wantY = ((event.clientY - rect.top) / rect.height) * 2 - 1
          }}
          onPointerLeave={() => {
            lean.wantX = 0
            lean.wantY = 0
          }}
          onFocusIn={(event) => {
            if (!(event.target instanceof HTMLElement)) return
            const slot = event.target.closest<HTMLElement>(".or-market-slot")

            if (slot?.dataset.id && event.target.matches(":focus-visible")) centre(slot.dataset.id)
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !view.turned) return
            const id = view.turned
            setView("turned", undefined)
            queueMicrotask(() => fronts.get(id)?.focus({ preventScroll: true }))
          }}
        >
          <For each={shown()}>
            {(card) => {
              const turned = () => view.turned === card.id

              return (
                <div class="or-market-slot" data-id={card.id} data-turned={turned()}>
                  <div class="or-market-deal">
                    <div class="or-market-turn" data-turned={turned()}>
                      <FrontFace
                        card={card}
                        turned={turned()}
                        label={t("openrho.market.front.turn", { name: card.name })}
                        ref={(element) => fronts.set(card.id, element)}
                        turn={() => flip(card)}
                      />
                      <BackFace
                        card={card}
                        turned={turned()}
                        label={
                          card.price
                            ? t("openrho.market.front.actionLabel", { action: card.action.label, price: card.price })
                            : card.action.label
                        }
                        ref={(element) => backs.set(card.id, element)}
                        open={() => open(card)}
                      />
                    </div>
                    <span class="or-market-card-back" aria-hidden="true" />
                  </div>
                </div>
              )
            }}
          </For>
          <Show when={view.deal.type === "dealing" && !view.still && !view.query.trim()}>
            <div
              class="or-market-pack"
              aria-hidden="true"
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget && view.deal.type === "dealing")
                  send({ type: "dealt", attempt: view.deal.attempt })
              }}
            >
              <i />
              <i />
              <i />
            </div>
          </Show>
        </div>
      </Show>
      <p class="rb-note or-market-note">{t("openrho.market.front.note")}</p>
      <p class="rb-note or-market-note">{t("openrho.market.marks")}</p>
    </Page>
  )
}
