import { catalog, filterCatalog, serverName, type Listing } from "@/marketplace/catalog"
import { apps, connectable, type Connectable, type ConnectState, type Server } from "@/marketplace/connect-apps"
import { connector, families, hostedApp, kindOf, pages, type Family } from "@/marketplace/plugins-model"
import type { PluginsRuntime } from "@/marketplace/live"
import { yourApps } from "@/marketplace/your-apps-model"
import type { PricedModel } from "../model-prices"
import { money } from "../panel-model"
import type { T } from "../use-t"
import type { Thing } from "./tabs"

/** What a thing's own page says of it, from the data alone. A fact that is not held is left out. */
export type Facts = {
  readonly name: string
  readonly does: string
  readonly reach?: string
  readonly price?: string
  readonly note?: string
}

/** What the page can do with it: the only actions the data really supports. */
export type Act =
  | { readonly type: "family"; readonly family: Family }
  | { readonly type: "hosted"; readonly listing: Listing; readonly app: Server }
  | { readonly type: "local"; readonly listing: Listing }
  | { readonly type: "app"; readonly app: (typeof apps)[number] }
  | { readonly type: "see"; readonly at: string }
  | { readonly type: "steps"; readonly at: string }
  | { readonly type: "locked"; readonly at: string }
  | { readonly type: "drive" }

export const familyOf = (id: Family["id"]) => families.find((item) => item.id === id)!

export const pageOf = (id: (typeof pages)[number]["id"]) => pages.find((item) => item.id === id)!

export const listingOf = (id: string) => catalog.find((item) => item.id === id)!

export const connectableOf = (id: Connectable["id"]) => connectable.find((item) => item.id === id)!

/** The same app as the Connectors page knows it, by its name. */
export const yourAppOf = (id: Connectable["id"]) => yourApps.find((item) => item.name === connectableOf(id).name)!

/** The account that connects the apps people name first. */
export const composio = apps.find((item) => item.server === "composio")!

const host = (url: string) => (URL.canParse(url) ? new URL(url).host : undefined)

const LIVE_PRICES = new Map<
  Family["id"],
  { model: string; words: "openrho.market.front.imagine.price" | "openrho.market.front.shaperho.price" }
>([
  ["imagine", { model: "image-default", words: "openrho.market.front.imagine.price" }],
  ["shaperho", { model: "forge.make", words: "openrho.market.front.shaperho.price" }],
])

/** A product's price from the live list, for its front card and its own page alike. Absent when the list is. */
export function livePrice(id: Family["id"], t: T, models?: readonly PricedModel[]) {
  const row = LIVE_PRICES.get(id)
  const value = models?.find((item) => item.id === row?.model)?.unitPrice

  if (!row || value === null || value === undefined) return undefined

  return t(row.words, { price: money(value, 4)! })
}

export function factsOf(item: Thing, t: T, models?: readonly PricedModel[]): Facts {
  switch (item.kind) {
    case "family": {
      const family = familyOf(item.id)

      return {
        name: family.name,
        does: family.line,
        reach: host(connector.url),
        price: livePrice(item.id, t, models) ?? family.price,
        note: family.cost,
      }
    }

    case "page": {
      const page = pageOf(item.id)

      return { name: page.name, does: page.line, price: page.price }
    }

    case "catalog": {
      const listing = listingOf(item.id)

      return {
        name: listing.name,
        does: listing.line,
        reach: listing.url ? host(listing.url) : undefined,
        note: t("openrho.market.plugin.by", { name: listing.author }),
      }
    }

    case "app": {
      const app = connectableOf(item.id)

      return {
        name: app.name,
        does: t(`openrho.market.app.${app.id}.does`),
        reach: host(composio.url),
        note: composio.privacy,
      }
    }

    case "addon":
      return {
        name: "DriveRho",
        does: t("openrho.market.front.driverho.line"),
        price: t("openrho.market.front.driverho.price"),
      }
  }
}

export function actOf(item: Thing): Act {
  switch (item.kind) {
    case "family":
      return { type: "family", family: familyOf(item.id) }
    case "page":
      return { type: "see", at: pageOf(item.id).url }
    case "catalog": {
      const listing = listingOf(item.id)

      // The catalogue's plugins, skills and agents have no way into OpenRho yet, so they stay locked.
      if (listing.category !== "MCP servers" || listing.closed) return { type: "locked", at: listing.source }
      const kind = kindOf(listing)

      if (kind === "hosted") return { type: "hosted", listing, app: hostedApp(listing) }

      if (kind === "local") return { type: "local", listing }

      return { type: "steps", at: listing.source }
    }

    case "app":
      return { type: "app", app: composio }
    case "addon":
      return { type: "drive" }
  }
}

/** How the runtime sees it, where the runtime is the one that can change it. */
export function stateOf(item: Thing, runtime: PluginsRuntime): ConnectState | undefined {
  switch (item.kind) {
    case "family":
      return runtime.family(familyOf(item.id))
    case "catalog": {
      const listing = listingOf(item.id)

      if (listing.category !== "MCP servers" || listing.closed) return undefined
      const kind = kindOf(listing)

      if (kind === "hosted") return runtime.state(hostedApp(listing))

      if (kind === "local") return runtime.local(listing)

      return undefined
    }

    // The app's own word: being signed in at the service that runs the connections connects no app yet.
    case "app": {
      if (runtime.apps.state(yourAppOf(item.id)) === "connected") return "connected"

      return runtime.state(composio) === "taken" ? "taken" : "off"
    }

    case "addon":
      return undefined
  }
}

/** Saved here and not taken away: the server is there, whatever state its sign-in is in. */
export const isAdded = (state: ConnectState | undefined) => state !== undefined && state !== "off" && state !== "taken"

/** "Added" is said of a connection that works. One still signing in, or refused, has its own words. */
export const saysAdded = (state: ConnectState | undefined) => state === "connected"

/** The bundled connectors a search of the Connectors page finds: the catalogue's MCP servers not already added. */
export function pickedConnectors(query: string, added: (server: string) => boolean): Listing[] {
  return filterCatalog(query).filter(
    (item) => item.category === "MCP servers" && !item.closed && !added(serverName(item)),
  )
}
