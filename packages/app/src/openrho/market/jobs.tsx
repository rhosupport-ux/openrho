import { createMemo, For, onMount, Show, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { OUR_APPS, type OurProduct } from "../brand/apps"
import { productMark } from "../brand/product-marks"
import { goTo } from "../go"
import { Button, Chevron, Failed, Glyph, Page, Picture, Tag } from "../kit"
import { Logo } from "../logo"
import { money, type Panel } from "../panel-model"
import { skillsWith } from "../skills/model"
import { useOffers } from "../offers"
import { useT } from "../use-t"
import type { Plugins } from "./connectors"
import { DRIVERHO_PICTURE, FAMILY_PICTURE, PAGE_PICTURE, SERVERS_PICTURE } from "./marks"
import type { Parts } from "./parts"
import { PLANS } from "./plans-data"
import { actOf, connectableOf, factsOf, listingOf, stateOf } from "./plugin-facts"
import { inTab, type JobTab, type Listed, type Thing } from "./tabs"

type Status = { readonly text: string; readonly tone?: "green" | "amber" | "red" }

const isThing = (item: Listed): item is Thing => item.kind !== "model" && item.kind !== "server" && item.kind !== "plan"

const isPlan = (item: Listed): item is Extract<Listed, { kind: "plan" }> => item.kind === "plan"

/** The picture a card wears: ours from the drawings, everybody else's from their mark. */
export function ThingMark(props: { item: Thing }) {
  switch (props.item.kind) {
    case "family":
      return <Picture src={FAMILY_PICTURE.get(props.item.id)!} />
    case "page":
      return <Picture src={PAGE_PICTURE.get(props.item.id)!} />
    case "addon":
      return <Picture src={DRIVERHO_PICTURE} />
    case "catalog":
      return <Logo name={listingOf(props.item.id).name} />
    case "app":
      return <Logo name={connectableOf(props.item.id).name} />
  }
}

/** One listed thing in its tab: its picture, its name, what it does, and whether it is already here. */
function ThingCard(props: { item: Thing; status?: () => Status | undefined; open: () => void }) {
  const t = useT()
  const facts = createMemo(() => factsOf(props.item, t))

  return (
    <button type="button" class="or-card or-ours" onClick={() => props.open()}>
      <ThingMark item={props.item} />
      <h3>{facts().name}</h3>
      <p>{facts().does}</p>
      <Show when={skillsWith(props.item.id)}>{(names) => <p>{t("openrho.addon.with", { names: names() })}</p>}</Show>
      <div class="or-foot">
        <Show when={facts().price} fallback={<span />}>
          {(price) => <small class="or-num">{price()}</small>}
        </Show>
        <span class="or-end">
          <Show when={props.status?.()} fallback={<Chevron />}>
            {(status) => <Tag tone={status().tone}>{status().text}</Tag>}
          </Show>
        </span>
      </div>
    </button>
  )
}

/** One of our apps: its sign, what you do with it, and the way in. */
function AppCard(props: { app: OurProduct; open: (item: Thing) => void }) {
  const t = useT()
  const platform = usePlatform()

  const open = () => {
    if (!("open" in props.app)) return
    const way = props.app.open

    if ("room" in way) return goTo("tools", way.room)

    if ("thing" in way) return props.open({ kind: "page", id: way.thing })

    platform.openExternal(way.url)
  }

  return (
    <div class="or-card or-ours" data-app={props.app.id}>
      <Picture src={productMark(props.app.sign)} />
      <h3>{props.app.name}</h3>
      <p>{t(props.app.line)}</p>
      <div class="or-foot or-app-ways">
        <Show when={"open" in props.app}>
          <Button kind="primary" small onClick={open}>
            {t("openrho.market.apps.open")}
          </Button>
        </Show>
        <Button small onClick={() => platform.openExternal(props.app.page)}>
          {t("openrho.market.apps.get")}
        </Button>
      </div>
    </div>
  )
}

/** A whole room of the Marketplace, shown in its own panel: Servers, Plans, Connectors, Add-ons. */
function PlaceCard(props: {
  mark: JSX.Element
  name: string
  line: string
  price?: () => string | undefined
  open: () => void
}) {
  return (
    <button type="button" class="or-card or-ours" onClick={() => props.open()}>
      {props.mark}
      <h3>{props.name}</h3>
      <p>{props.line}</p>
      <div class="or-foot">
        <Show when={props.price?.()} fallback={<span />}>
          {(price) => <small class="or-num">{price()}</small>}
        </Show>
        <span class="or-end">
          <Chevron />
        </span>
      </div>
    </button>
  )
}

/** Marketplace > a job tab: everything a person can get done here, each with a page of its own. */
export function JobsPlace(props: {
  tab: JobTab
  header: JSX.Element
  plugins: Plugins
  parts: Parts
  navigate: (panel: Panel) => void
  open: (item: Thing) => void
}) {
  const t = useT()
  const language = useLanguage()
  const [offers] = useOffers()
  const items = createMemo(() => inTab(props.tab))

  // A tab changes nothing, so a change's error on it was left by a page the person has already closed.
  onMount(() => props.plugins.runtime.clearError())

  const cheapest = () => {
    const loaded = offers.state === "ready" || offers.state === "refreshing"

    return loaded && !offers.error ? offers.latest?.[0] : undefined
  }

  const serversPrice = () => {
    const offer = cheapest()
    const price = offer ? money(offer.priceMonthly, 4) : undefined

    return price ? t("openrho.market.front.servers.price", { price }) : undefined
  }

  const status = (item: Thing): Status | undefined => {
    if (item.kind === "addon") {
      const part = props.parts.driverho()

      return part?.installed && part.on ? { text: t("openrho.conn.added"), tone: "green" } : undefined
    }

    const state = stateOf(item, props.plugins.runtime)

    if (state === "connected")
      return {
        text: item.kind === "app" ? t("openrho.market.app.connected") : t("openrho.conn.added"),
        tone: "green",
      }

    if (state === "sign-in") return { text: t("openrho.conn.signIn"), tone: "amber" }

    if (state === "pending") return { text: t("openrho.conn.starting"), tone: "amber" }

    if (state === "failed") return { text: t("openrho.market.plugin.failedShort"), tone: "red" }

    if (state === "taken") return { text: t("openrho.market.plugin.taken"), tone: "amber" }

    const act = actOf(item)

    if (act.type === "locked") return { text: t("openrho.market.plugin.notYet"), tone: "amber" }

    if (act.type === "steps") return { text: t("openrho.market.plugin.byHand"), tone: "amber" }

    return undefined
  }

  return (
    <Page wide>
      {props.header}
      <p class="or-lead">{t(`openrho.market.jobs.${props.tab}.lead`)}</p>
      <Show when={props.plugins.runtime.error()}>
        {(text) => <Failed text={text()} onRetry={() => props.plugins.runtime.retry()} />}
      </Show>
      <div class="or-three">
        <Show when={props.tab === "apps"}>
          <For each={OUR_APPS}>{(app) => <AppCard app={app} open={props.open} />}</For>
        </Show>
        <For each={items().filter(isThing)}>
          {(item) => <ThingCard item={item} status={() => status(item)} open={() => props.open(item)} />}
        </For>
        <For each={items().filter(isPlan)}>
          {(item) => {
            const plan = PLANS.find((entry) => entry.item === item.id)!

            return (
              <PlaceCard
                mark={<span class="or-job-mark or-num">{`$${plan.price}`}</span>}
                name={plan.name}
                line={t("openrho.goods.plans.credits", { count: plan.credits.toLocaleString(language.intl()) })}
                price={() =>
                  t("openrho.market.front.plan.price", {
                    price: `$${plan.price}`,
                  })
                }
                open={() => props.navigate("plans")}
              />
            )
          }}
        </For>
        <Show when={items().some((item) => item.kind === "server")}>
          <PlaceCard
            mark={<Picture src={SERVERS_PICTURE} />}
            name={t("openrho.market.tab.servers")}
            line={t("openrho.market.front.servers.line")}
            price={serversPrice}
            open={() => props.navigate("servers")}
          />
          <PlaceCard
            mark={<Picture src={SERVERS_PICTURE} />}
            name={t("openrho.keep.place")}
            line={t("openrho.keep.place.line")}
            open={() => props.navigate("always-on")}
          />
        </Show>
        <Show when={props.tab === "files"}>
          <PlaceCard
            mark={
              <span class="or-job-mark">
                <Glyph name="plus" />
              </span>
            }
            name={t("openrho.market.jobs.more")}
            line={t("openrho.market.jobs.more.line")}
            open={() => props.navigate("connectors")}
          />
        </Show>
        {/* Always there: what is not ready yet stands in it, said so. */}
        <Show when={props.tab === "business"}>
          <PlaceCard
            mark={
              <span class="or-job-mark">
                <Glyph name="gear" />
              </span>
            }
            name={t("openrho.market.tab.addons")}
            line={t("openrho.market.jobs.addons.line")}
            open={() => props.navigate("addons")}
          />
        </Show>
      </div>
      {/* The line about other companies' names has no place under our own. */}
      <Show when={props.tab !== "apps"}>
        <p class="rb-note or-market-note">{t("openrho.market.marks")}</p>
      </Show>
    </Page>
  )
}
