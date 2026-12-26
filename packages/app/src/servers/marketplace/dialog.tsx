import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { MenuScroll } from "@openrho/ui/menu-scroll"
import { useTheme } from "@openrho/ui/theme/context"
import { createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { SERVERS_URL } from "@/openrho/model"
import { Option } from "effect"
import {
  canBuy,
  catalogOffers,
  decodeCatalog,
  emptyFilters,
  filterOffers,
  gigabytes,
  hasMissingSources,
  money,
  PAGE_SIZE,
  placeNote,
  type ServerFilters,
  type ServerOffer,
} from "./catalog"
import { transitionCatalog, type CatalogEvent, type CatalogState } from "./machine"
import "./dialog.css"

function ServerCard(props: { row: ServerOffer; buy: (id: string) => void }) {
  const { t } = useLanguage()
  const row = props.row

  const flag = /^[A-Z]{2}$/.test(row.countryCode)
    ? Array.from(row.countryCode, (ch) => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65)).join("")
    : ""

  return (
    <article class="server-market-card" aria-label={`${row.city}, ${row.vcpu} vCPU · ${row.arch}`}>
      <div class="server-market-place">
        <span aria-hidden="true">
          {flag} <small>{row.countryCode}</small>
        </span>
        <div>
          <h3>{row.city}</h3>
          <Show when={placeNote(row)}>
            <p>{placeNote(row)}</p>
          </Show>
        </div>
      </div>
      <div class="server-market-price">
        <strong>{gigabytes(row.memoryGb)}</strong>
        <b>
          {money(row.priceMonthly)} <small>{t("openrho.market.month")}</small>
        </b>
      </div>
      <dl>
        <div>
          <dt>{t("openrho.market.processor")}</dt>
          <dd>
            {row.vcpu} vCPU · {row.arch}
          </dd>
        </div>
        <div>
          <dt>{t("openrho.market.storage")}</dt>
          <dd>{gigabytes(row.storageGb)}</dd>
        </div>
        <div>
          <dt>{t("openrho.market.transfer")}</dt>
          <dd>
            {row.provider === "hetzner"
              ? t("openrho.market.transferOutgoing", { size: `${row.transfer.allowanceTb} TB` })
              : `${row.transfer.allowanceTb} TB`}
          </dd>
        </div>
      </dl>
      <Show
        when={canBuy(row)}
        fallback={
          <p class="server-market-unavailable">
            {t(row.inStock ? "openrho.market.comingSoon" : "openrho.market.soldOut")}
          </p>
        }
      >
        <button class="rb-btn server-market-buy" type="button" onClick={() => props.buy(row.id)}>
          {t("openrho.market.buy")}
        </button>
      </Show>
    </article>
  )
}

export function ServerMarketplace() {
  const { t } = useLanguage()
  const platform = usePlatform()
  const theme = useTheme()
  const [state, setState] = createSignal<CatalogState>({ type: "idle" })
  const [ui, setUI] = createStore({ filters: { ...emptyFilters }, limit: PAGE_SIZE, checkout: false })
  let request: AbortController | undefined
  let slowTimer: ReturnType<typeof setTimeout> | undefined

  const dispatch = (event: CatalogEvent) => setState((previous) => transitionCatalog(previous, event))

  const stop = () => {
    request?.abort()
    clearTimeout(slowTimer)
  }

  const offline = () => {
    stop()
    dispatch({ type: "offline" })
  }

  const load = () => {
    if (!navigator.onLine) return offline()

    const before = state()
    const active = dispatch({ type: "load" })

    if (active === before || active.type !== "loading") return

    const attempt = active.attempt
    const controller = new AbortController()
    request = controller
    slowTimer = setTimeout(() => dispatch({ type: "slow", attempt }), 4_000)
    const timeout = slowTimer
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)])

    void (platform.fetch ?? fetch)(new URL("/v1/servers/catalog", SERVERS_URL), {
      credentials: "omit",
      signal,
    })
      .then(async (response) => {
        if (!response.ok) return dispatch({ type: "failed", attempt })
        const decoded = Option.getOrUndefined(decodeCatalog(await response.json()))

        if (!decoded) return dispatch({ type: "failed", attempt })
        const rows = catalogOffers(decoded)
        const partial = hasMissingSources(decoded)

        return dispatch(
          partial && !rows.length ? { type: "failed", attempt } : { type: "loaded", attempt, rows, partial },
        )
      })
      .catch(() => {
        if (controller.signal.aborted) return

        if (!navigator.onLine) return offline()
        dispatch({ type: "failed", attempt })
      })
      .finally(() => clearTimeout(timeout))
  }

  onMount(() => {
    load()
    window.addEventListener("offline", offline)
    window.addEventListener("online", load)
  })
  onCleanup(() => {
    dispatch({ type: "disposed" })
    stop()
    window.removeEventListener("offline", offline)
    window.removeEventListener("online", load)
  })

  const ready = createMemo(() => {
    const current = state()

    return current.type === "ready" ? current : undefined
  })

  const loading = createMemo(() => {
    const current = state()

    return current.type === "loading" ? current : undefined
  })

  const rows = () => ready()?.rows ?? []
  const visible = createMemo(() => filterOffers(rows(), ui.filters))
  const countries = createMemo(() => [...new Set(rows().map((row) => row.country))].sort())
  const memory = createMemo(() => [...new Set(rows().map((row) => row.memoryGb))].sort((a, b) => a - b))
  const arch = createMemo(() => [...new Set(rows().map((row) => row.arch))].sort())

  const prices = createMemo(() => {
    const values = [...new Set(rows().map((row) => row.priceMonthly))].sort((a, b) => a - b)

    if (values.length <= 5) return values

    return [
      ...new Set([0.1, 0.25, 0.5, 0.75, 1].map((fraction) => values[Math.floor(fraction * (values.length - 1))]!)),
    ]
  })

  const filter = (key: keyof ServerFilters, value: string) => {
    setUI("filters", key, value)
    setUI("limit", PAGE_SIZE)
  }

  const buy = (id: string) => {
    platform.openExternal(`${SERVERS_URL}?server=${encodeURIComponent(id)}`)
    setUI("checkout", true)
  }

  return (
    <Dialog
      size="x-large"
      fit={state().type === "error" || state().type === "offline"}
      class="server-market"
      containerClass="server-market-container"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
    >
      <DialogHeader>
        <DialogTitleGroup title={t("openrho.market.title")} description={t("openrho.market.description")} />
      </DialogHeader>
      <Show when={ui.checkout}>
        <p class="server-market-checkout" role="status">
          {t("openrho.market.checkout")}
        </p>
      </Show>
      <DialogBody class="server-market-body">
        <MenuScroll class="min-h-0 flex-1" viewportClass="server-market-scroll">
          <Switch>
            <Match when={loading()} keyed>
              {(pending) => (
                <>
                  {/* The cards below are the shapes; the words stay for a screen reader only. */}
                  <p class="sr-only" role="status">
                    {t(pending.slow ? "openrho.market.slow" : "openrho.market.loading")}
                  </p>
                  <div class="server-market-grid" aria-hidden="true">
                    <For each={[1, 2]}>
                      {() => (
                        <div class="server-market-card server-market-skeleton">
                          <i />
                          <i />
                          <i />
                        </div>
                      )}
                    </For>
                  </div>
                </>
              )}
            </Match>
            <Match when={state().type === "offline"}>
              <div class="server-market-state" role="status">
                <strong>{t("openrho.market.offline")}</strong>
                <p>{t("openrho.market.offlineHint")}</p>
              </div>
            </Match>
            <Match when={state().type === "error"}>
              <div class="server-market-state">
                <strong role="alert">{t("openrho.market.failed")}</strong>
                <button type="button" class="rb-btn" onClick={load}>
                  {t("openrho.market.retry")}
                </button>
              </div>
            </Match>
            <Match when={ready()} keyed>
              {(catalog) => (
                <>
                  <Show when={catalog.partial}>
                    <div class="server-market-notice" role="status">
                      <p>{t("openrho.market.partial")}</p>
                      <button type="button" class="rb-btn" onClick={load}>
                        {t("openrho.market.retry")}
                      </button>
                    </div>
                  </Show>
                  <Show when={!catalog.partial && !catalog.rows.some((row) => row.inStock)}>
                    <div class="server-market-state" role="status">
                      <strong>{t("openrho.market.empty")}</strong>
                      <p>{t("openrho.market.emptyHint")}</p>
                    </div>
                  </Show>
                  <Show when={rows().length}>
                    <fieldset class="server-market-locations">
                      <legend>{t("openrho.market.location")}</legend>
                      <For each={["", ...countries()]}>
                        {(country) => (
                          <button
                            type="button"
                            class="rb-btn"
                            aria-pressed={ui.filters.country === country}
                            onClick={() => filter("country", country)}
                          >
                            {country || t("openrho.market.locations")}
                          </button>
                        )}
                      </For>
                    </fieldset>
                    <div class="server-market-filters">
                      <select
                        aria-label={t("openrho.market.memory")}
                        value={ui.filters.memory}
                        onChange={(e) => filter("memory", e.currentTarget.value)}
                      >
                        <option value="">{t("openrho.market.memory")}</option>
                        <For each={memory()}>
                          {(value) => (
                            <option value={value}>
                              {t("openrho.market.memoryOption", { size: gigabytes(value) })}
                            </option>
                          )}
                        </For>
                      </select>
                      <select
                        aria-label={t("openrho.market.arch")}
                        value={ui.filters.arch}
                        onChange={(e) => filter("arch", e.currentTarget.value)}
                      >
                        <option value="">{t("openrho.market.arch")}</option>
                        <For each={arch()}>{(value) => <option value={value}>{value}</option>}</For>
                      </select>
                      <select
                        aria-label={t("openrho.market.price")}
                        value={ui.filters.price}
                        onChange={(e) => filter("price", e.currentTarget.value)}
                      >
                        <option value="">{t("openrho.market.price")}</option>
                        <For each={prices()}>
                          {(value) => (
                            <option value={value}>{t("openrho.market.priceOption", { price: money(value) })}</option>
                          )}
                        </For>
                      </select>
                    </div>
                    <Show
                      when={visible().length}
                      fallback={
                        <div class="server-market-state">
                          <strong role="status">{t("openrho.market.noMatch")}</strong>
                          <button
                            type="button"
                            class="rb-btn"
                            onClick={() => {
                              setUI("filters", { ...emptyFilters })
                              setUI("limit", PAGE_SIZE)
                            }}
                          >
                            {t("openrho.market.clear")}
                          </button>
                        </div>
                      }
                    >
                      <p role="status" class="server-market-count">
                        {t("openrho.market.results", {
                          visible: Math.min(ui.limit, visible().length),
                          total: visible().length,
                        })}
                      </p>
                      <div class="server-market-grid">
                        <For each={visible().slice(0, ui.limit)}>{(row) => <ServerCard row={row} buy={buy} />}</For>
                      </div>
                      <Show when={visible().length > ui.limit}>
                        <button
                          type="button"
                          class="rb-btn server-market-more"
                          onClick={() => setUI("limit", ui.limit + PAGE_SIZE)}
                        >
                          {t("openrho.market.more", { count: Math.min(PAGE_SIZE, visible().length - ui.limit) })}
                        </button>
                      </Show>
                    </Show>
                  </Show>
                </>
              )}
            </Match>
          </Switch>
        </MenuScroll>
      </DialogBody>
    </Dialog>
  )
}
