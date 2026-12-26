import type { ServerOffer } from "@/servers/marketplace/catalog"
import { tokens } from "../box/pills"
import { OUR_PRODUCTS } from "../brand/apps"
import type { PricedModel } from "../model-prices"
import { money, type Panel } from "../panel-model"
import type { T } from "../use-t"
import { families, pages } from "@/marketplace/plugins-model"
import { PLANS } from "./plans-data"
import { factsOf, type Facts, livePrice } from "./plugin-facts"
import { listedThings, type Thing } from "./tabs"

export type FrontMark =
  | { type: "product"; id: string }
  | { type: "logo"; name: string; model?: boolean }
  | { type: "big"; name: string; note: string }

export type FrontCard = {
  readonly id: string
  readonly kind: "ours" | "server" | "model" | "connector" | "plan"
  readonly name: string
  readonly detail: string
  readonly price?: string
  readonly mark: FrontMark
  readonly action: {
    readonly label: string
    readonly panel?: Panel
    readonly external?: string
    /** The thing's own page, where it can be added or taken off. */
    readonly thing?: Thing
  }
}

type Input = {
  readonly t: T
  readonly models?: readonly PricedModel[]
  readonly servers?: readonly ServerOffer[]
  readonly locale?: string
  /** What the person typed into Search it all; every listed thing it finds gets a card. */
  readonly query?: string
}

// A card's line says what gets better for the person, so what the thing is has to be searchable from here.
const WHAT: Record<string, string> = {
  "own-servers": "cloud computer",
  "own-vision": "picture photo",
}

/** The shop window: ours in the drawing's order, with a few of every other kind between them. */
export function frontCards(input: Input): FrontCard[] {
  const t = input.t
  const models = input.models ?? []
  const family = (id: (typeof families)[number]["id"]) => families.find((item) => item.id === id)!
  const page = (id: (typeof pages)[number]["id"]) => pages.find((item) => item.id === id)!

  const own = (id: string, name: string, price: string | undefined, action: FrontCard["action"]): FrontCard => ({
    id: `own-${id}`,
    kind: "ours",
    name,
    detail: t(`openrho.market.front.${id}.line`),
    price,
    mark: { type: "product", id },
    action,
  })

  const cheapest = input.servers?.[0]

  // A product's card opens its own page, where its price, its reach and its Add or Remove live.
  const product = (id: (typeof families)[number]["id"], name: string): FrontCard["action"] => ({
    label: t("openrho.market.front.action.see", { name }),
    thing: { kind: "family", id },
  })

  const ours = [
    own("imagine", family("imagine").name, livePrice("imagine", t, models), product("imagine", family("imagine").name)),
    own("voice", family("voice").name, family("voice").price, product("voice", family("voice").name)),
    own(
      "search",
      family("search").name,
      t("openrho.market.front.search.price"),
      product("search", family("search").name),
    ),
    own(
      "shaperho",
      family("shaperho").name,
      livePrice("shaperho", t, models),
      product("shaperho", family("shaperho").name),
    ),
    own(
      "vision",
      family("vision").name,
      t("openrho.market.front.vision.price"),
      product("vision", family("vision").name),
    ),
    own(
      "servers",
      t("openrho.market.tab.servers"),
      cheapest && t("openrho.market.front.servers.price", { price: money(cheapest.priceMonthly, 4)! }),
      {
        label: t("openrho.market.front.action.servers"),
        panel: "servers",
      },
    ),
    own("driverho", "DriveRho", t("openrho.market.front.driverho.price"), {
      label: t("openrho.market.front.action.see", { name: "DriveRho" }),
      thing: { kind: "addon", id: "driverho" },
    }),
    own("deskrho", page("deskrho").name, page("deskrho").price, {
      label: t("openrho.market.front.action.see", { name: page("deskrho").name }),
      thing: { kind: "page", id: "deskrho" },
    }),
    own("reviews", page("reviews").name, page("reviews").price, {
      label: t("openrho.market.front.action.see", { name: page("reviews").name }),
      thing: { kind: "page", id: "reviews" },
    }),
    // The two with no page inside the app open their page on our site.
    ...OUR_PRODUCTS.flatMap((product): FrontCard[] =>
      "belt" in product
        ? [
            {
              id: `own-${product.id}`,
              kind: "ours",
              name: product.name,
              detail: t(product.belt),
              mark: { type: "product", id: product.id },
              action: { label: t("openrho.market.front.action.see", { name: product.name }), external: product.page },
            },
          ]
        : [],
    ),
  ]

  const picked =
    models.find((item) => item.id === "deepseek-ai/DeepSeek-V4-Pro") ??
    models.find((item) => item.maker !== "RHOBEAR" && item.inputPerM !== null && item.outputPerM !== null)

  const connector = (id: "github" | "canva", thing: Thing): FrontCard => ({
    id: `connector-${id}`,
    kind: "connector",
    name: t(`openrho.market.front.${id}.name`),
    detail: t(`openrho.market.front.${id}.line`),
    price: t("openrho.market.front.freeToConnect"),
    mark: { type: "logo", name: t(`openrho.market.front.${id}.name`) },
    action: { label: t("openrho.market.front.action.see", { name: t(`openrho.market.front.${id}.name`) }), thing },
  })

  const others: FrontCard[] = [
    connector("github", { kind: "app", id: "github" }),
    connector("canva", { kind: "app", id: "canva" }),
  ]

  // A listed thing with no card of its own in the drawing: the search gives it one that opens its page.
  const thingCard = (item: Thing, facts: Facts): FrontCard => ({
    id: `thing-${item.kind}-${item.id}`,
    kind: item.kind === "catalog" || item.kind === "app" ? "connector" : "ours",
    name: facts.name,
    detail: facts.does,
    price: facts.price,
    mark:
      item.kind === "catalog" || item.kind === "app"
        ? { type: "logo", name: facts.name }
        : { type: "product", id: item.id },
    action: { label: t("openrho.market.front.action.see", { name: facts.name }), thing: item },
  })

  if (picked) {
    const cost =
      picked.inputPerM !== null && picked.outputPerM !== null
        ? t("openrho.goods.models.price", { in: money(picked.inputPerM, 4)!, out: money(picked.outputPerM, 4)! })
        : undefined

    others.push({
      id: `model-${picked.id}`,
      kind: "model",
      name: picked.name,
      detail: picked.context
        ? t("openrho.goods.models.context", {
            maker: picked.maker,
            size: tokens(picked.context, input.locale ?? "en-US"),
          })
        : picked.maker,
      price: cost,
      mark: { type: "logo", name: picked.maker, model: true },
      action: { label: t("openrho.market.front.action.models"), panel: "models" },
    })
  }

  if (cheapest)
    others.push({
      id: `server-${cheapest.id}`,
      kind: "server",
      name: cheapest.city,
      detail: t("openrho.goods.servers.detail", {
        place: [cheapest.country, cheapest.city].join(", "),
        storage: `${cheapest.storageGb} GB`,
        transfer: cheapest.transfer.allowanceTb.toLocaleString(input.locale ?? "en-US"),
        arch: cheapest.arch,
      }),
      price: t("openrho.market.front.server.price", { price: money(cheapest.priceMonthly, 4)! }),
      mark: { type: "big", name: `${cheapest.memoryGb} GB`, note: t("openrho.market.front.memory") },
      action: { label: t("openrho.market.front.action.servers"), panel: "servers" },
    })

  others.push(
    ...PLANS.map(
      (plan): FrontCard => ({
        id: `plan-${plan.item}`,
        kind: "plan",
        name: plan.name,
        detail: t("openrho.market.front.plan.line"),
        price: t("openrho.market.front.plan.price", { price: `$${plan.price}` }),
        mark: { type: "big", name: `$${plan.price}`, note: t("openrho.goods.month") },
        action: { label: t("openrho.market.front.action.plans"), panel: "plans" },
      }),
    ),
  )

  const all = ours.flatMap((card, index) => (others[index] ? [card, others[index]] : [card]))
  const wanted = input.query?.trim().toLowerCase()

  if (!wanted) return all

  // The cards already in the drawing, plus one for every other listed thing the words reach. A card's thing is
  // searched by the words on its own page too, not only by the card's different copy.
  const words = (card: FrontCard) => {
    const thing = card.action.thing
    const facts = thing ? factsOf(thing, t) : undefined

    const also = OUR_PRODUCTS.find((product) => card.id === `own-${product.id}`)?.find.join(" ") ?? ""

    return `${card.name} ${card.detail} ${card.kind} ${also} ${WHAT[card.id] ?? ""} ${facts ? `${facts.name} ${facts.does}` : ""}`.toLowerCase()
  }

  const shown = all.filter((card) => words(card).includes(wanted))

  const onCard = new Set(
    all.flatMap((card) => (card.action.thing ? [`${card.action.thing.kind}:${card.action.thing.id}`] : [])),
  )

  return [
    ...shown,
    ...listedThings().flatMap((item) => {
      if (item.kind === "model" || item.kind === "server" || item.kind === "plan") return []

      if (onCard.has(`${item.kind}:${item.id}`)) return []
      const facts = factsOf(item, t)

      return `${facts.name} ${facts.does}`.toLowerCase().includes(wanted) ? [thingCard(item, facts)] : []
    }),
  ]
}
