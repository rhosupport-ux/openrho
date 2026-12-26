import { Option } from "effect"
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type JSX,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import {
  canBuy,
  catalogOffers,
  decodeCatalog,
  emptyFilters,
  filterOffers,
  gigabytes,
  money,
  type ServerFilters,
} from "@/servers/marketplace/catalog"
import spaces from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-servers.svg"
import { onAccountChange } from "../account"
import { unreachedWords } from "../offline"
import { arrived } from "../arrived"
import { takeWhat } from "../go"
import { Button, Choose, Failed, Line, List, Loading, Page, Picture, Section, Tag } from "../kit"
import { firstTime } from "../moment"
import { ACCOUNT_URL, SERVERS_URL } from "../model"
import { shortDate } from "../panel-model"
import { useRhobear } from "../shared"
import { useT } from "../use-t"
import { ServerWalkPanel } from "./server-walk-panel"
import { isReadyServer, lookAgain, polling, serverTag, serverWalk, shownWalk, unlisted, waiting } from "./server-walk"

const FIRST = 8

/** While the cloud is setting a server up, the page looks again this often. */
const EVERY_MS = 15_000

const STEP = 24

const MEMORY = ["4", "8", "16", "32"]

const PRICES = ["10", "20", "40", "80"]

/** Marketplace > Servers (screens m-servers, m-servers-new): what the account rents, and every server there is now. */
export function ServersPlace(props: { header: JSX.Element }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const rhobear = useRhobear()
  // A place may be opened for a size already: the memory card sends "memory:<GB>" for what its chats hold now.
  const wanted = takeWhat()
  const asked = wanted?.startsWith("memory:") ? wanted.slice("memory:".length) : ""
  const registry = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const [rented, rentedActions] = createResource(() => rhobear.servers())
  const [order, orderActions] = createResource(() => rhobear.serverOrder())
  onAccountChange(() => {
    void rentedActions.refetch()
    void orderActions.refetch()
  })
  const [filters, setFilters] = createStore<ServerFilters>({ ...emptyFilters, memory: asked })
  const [count, setCount] = createSignal(FIRST)
  const [picked, setPicked] = createSignal<string>()
  const [closed, setClosed] = createSignal(false)
  const [first, setFirst] = createSignal(false)
  // The person went to pay for a server: the order can appear before this page has one.
  const [buying, setBuying] = createSignal(false)

  // The asked size stands among the usual ones, so the choice shows and can be changed.
  const memories = () =>
    !asked || MEMORY.includes(asked) ? MEMORY : [...MEMORY, asked].toSorted((a, b) => Number(a) - Number(b))

  const [offers, actions] = createResource(async () => {
    const response = await (platform.fetch ?? fetch)(new URL("/v1/servers/catalog", SERVERS_URL), {
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
    })

    const catalog = response.ok ? Option.getOrUndefined(decodeCatalog(await response.json())) : undefined

    if (!catalog) throw new Error("The server catalog could not be read")

    // The cheapest that can be bought now comes first; what is sold out stands at the end.
    return catalogOffers(catalog).toSorted(
      (a, b) => Number(canBuy(b)) - Number(canBuy(a)) || a.priceMonthly - b.priceMonthly,
    )
  })

  const all = () => (offers.error ? [] : (offers.latest ?? []))

  const shown = createMemo(() => filterOffers(all(), filters))

  // An order that could not be read throws when it is looked at, and would take the whole shop with it.
  const ordered = () => arrived(order) ?? undefined

  const mine = () => (rented.error ? [] : (rented.latest?.servers ?? []))

  // A computer reached through the account starts a chat only in a folder it has opened, as Machines does.
  const folder = (key: ServerConnection.Key) => {
    if (!key.startsWith("computers:")) return

    const projects = global.serverCtx(key)?.projects

    return (projects?.last() ?? projects?.unique()[0])?.worktree
  }

  const computers = () =>
    registry.list.map((conn) => {
      const key = ServerConnection.key(conn)

      return { key, name: conn.displayName ?? conn.label, folder: folder(key) }
    })

  const walk = createMemo(() =>
    serverWalk({
      order: ordered(),
      servers: mine(),
      picked: picked(),
      closed: closed(),
      first: first(),
      computers: computers(),
    }),
  )

  const view = createMemo(() => {
    const now = walk()

    return shownWalk(now) ? now : undefined
  })

  // The first ready server opens the walk once; firstTime keeps that to once per computer, in the store the rest of
  // OpenRho already uses for a first connection.
  let askedFirst = false

  createEffect(() => {
    if (askedFirst) return

    if (ordered()?.status !== "ready" && !mine().some(isReadyServer)) return

    askedFirst = true

    setFirst(firstTime("server"))
  })

  // After Buy: look again at once when the window comes back, then every 15 seconds while the cloud is setting it up.
  // Never while hidden, and never when there is nothing to wait for.
  createEffect(() => {
    if (polling(ordered()?.status)) setBuying(false)
  })

  // Closing the card of an order that is over was not about the next one. A read that failed is no new order.
  createEffect<boolean>((was) => {
    const status = ordered()?.status

    if (status === undefined) return was

    const now = waiting(status)

    if (now && !was) setClosed(false)

    return now
  }, false)

  const waitingNow = () =>
    buying() || waiting(ordered()?.status) || mine().some((server) => server.status === "setting_up")

  // One read that failed must not end the looking: the server may be half set up.
  const pollingNow = () =>
    !!order.error ||
    polling(ordered()?.status) ||
    mine().some((server) => server.status === "setting_up") ||
    // Only while the card without its server's details stands there.
    (view()?.kind === "ready" && unlisted(ordered(), mine()))

  const again = () => {
    if (document.visibilityState !== "visible") return

    void orderActions.refetch()

    void rentedActions.refetch()
  }

  onMount(() => {
    const seen = () => {
      if (lookAgain(document.visibilityState === "visible", waitingNow())) again()
    }

    const tick = () => {
      if (lookAgain(document.visibilityState === "visible", pollingNow())) again()
    }

    document.addEventListener("visibilitychange", seen)

    window.addEventListener("focus", seen)

    const timer = setInterval(tick, EVERY_MS)

    onCleanup(() => {
      document.removeEventListener("visibilitychange", seen)

      window.removeEventListener("focus", seen)

      clearInterval(timer)
    })
  })

  // Open It Here starts a chat on the server's own computer, in the folder that computer has open.
  const openHere = (key: string) => {
    const computer = computers().find((item) => item.key === key)

    if (!computer?.folder) return

    global.serverCtx(computer.key)?.projects.touch(computer.folder)
    void tabs.newDraft({ server: computer.key, directory: computer.folder })
  }

  const distinct = (of: (row: ReturnType<typeof all>[number]) => string) => [...new Set(all().map(of))].toSorted()

  const none = (label: string) => ({ value: "", label })

  const choose = (key: keyof ServerFilters, label: string, options: { value: string; label: string }[]) => (
    <Choose
      label={label}
      value={filters[key]}
      options={[none(label), ...options]}
      onChange={(value) => {
        setFilters(key, value)
        setCount(FIRST)
      }}
    />
  )

  return (
    <Page wide>
      {props.header}
      <Show when={view()}>
        {(shown) => (
          <ServerWalkPanel
            walk={shown()}
            onClose={() => {
              setPicked(undefined)
              setClosed(true)
            }}
            onOpenHere={openHere}
            onServers={() => {
              setBuying(true)
              platform.openExternal(view()?.kind === "awaiting_payment" ? SERVERS_URL : ACCOUNT_URL)
            }}
          />
        )}
      </Show>
      <Show when={rented.error}>
        <Failed text={t("openrho.servers.failed")} onRetry={() => void rentedActions.refetch()} />
      </Show>
      <Show
        when={mine().length}
        fallback={
          <Show when={!shownWalk(walk())}>
            <p class="or-lead">{t("openrho.goods.servers.lead")}</p>
          </Show>
        }
      >
        <Section label={t("openrho.servers.yours")}>
          <List>
            <For each={mine()}>
              {(server) => {
                const status = serverTag(server.status)
                const since = shortDate(server.createdAt, language.intl())

                return (
                  <Line
                    icon={<Picture src={spaces} />}
                    title={server.name || server.tier.slice(0, 1).toUpperCase() + server.tier.slice(1)}
                    detail={since && t("openrho.servers.since", { date: since })}
                    onOpen={() => setPicked(server.id)}
                    end={<Show when={status}>{(tag) => <Tag tone={tag().tone}>{t(tag().key)}</Tag>}</Show>}
                  />
                )
              }}
            </For>
          </List>
        </Section>
      </Show>
      <Section label={t("openrho.market.title")}>
        <div class="or-row">
          {choose(
            "country",
            t("openrho.goods.servers.places"),
            distinct((row) => row.country).map((value) => ({ value, label: value })),
          )}
          {choose(
            "memory",
            t("openrho.goods.servers.memory"),
            memories().map((value) => ({
              value,
              label: t("openrho.goods.servers.memoryFrom", { size: gigabytes(Number(value)) }),
            })),
          )}
          {choose(
            "price",
            t("openrho.goods.servers.price"),
            PRICES.map((value) => ({
              value,
              label: t("openrho.goods.servers.priceTo", { price: money(Number(value)) }),
            })),
          )}
          {choose(
            "arch",
            t("openrho.goods.servers.arch"),
            distinct((row) => row.arch).map((value) => ({ value, label: value })),
          )}
          <span class="rb-grow" />
          <Show when={!offers.error && offers.latest}>
            <small class="or-num rb-soft">
              {t("openrho.goods.servers.count", { shown: shown().length, all: all().length })}
            </small>
          </Show>
        </div>
        <Show
          when={!offers.error}
          fallback={
            <Failed
              text={t(unreachedWords(offers.error) ?? "openrho.market.failed")}
              onRetry={() => void actions.refetch()}
            />
          }
        >
          <Show when={offers.latest} fallback={<Loading rows={6} />}>
            <List>
              <For each={shown().slice(0, count())}>
                {(row) => (
                  <Line
                    icon={<Picture src={spaces} />}
                    title={t.count("openrho.goods.servers.title", row.vcpu, { memory: gigabytes(row.memoryGb) })}
                    detail={t("openrho.goods.servers.detail", {
                      place: [row.country, row.city].join(", "),
                      storage: gigabytes(row.storageGb),
                      transfer: row.transfer.allowanceTb.toLocaleString(language.intl()),
                      arch: row.arch,
                    })}
                    end={
                      <>
                        <span class="or-num">
                          <b>{money(row.priceMonthly)}</b> <small>{t("openrho.goods.month")}</small>
                        </span>
                        <Show when={canBuy(row)} fallback={<Tag>{t("openrho.market.soldOut")}</Tag>}>
                          <Button
                            kind="primary"
                            small
                            label={t("openrho.servers.buyOne", { price: money(row.priceMonthly) })}
                            onClick={() => {
                              setBuying(true)
                              platform.openExternal(`${SERVERS_URL}?server=${encodeURIComponent(row.id)}`)
                            }}
                          >
                            {t("openrho.market.buy")}
                          </Button>
                        </Show>
                      </>
                    }
                  />
                )}
              </For>
              <Show when={!shown().length}>
                <Line title={t("openrho.market.noMatch")} />
              </Show>
              <Show when={shown().length > count()}>
                <div class="rb-li or-middle">
                  <Button small onClick={() => setCount((now) => now + STEP)}>
                    {t("openrho.goods.more", { count: Math.min(STEP, shown().length - count()) })}
                  </Button>
                </div>
              </Show>
            </List>
          </Show>
        </Show>
      </Section>
    </Page>
  )
}
