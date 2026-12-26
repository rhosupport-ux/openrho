import { catalog } from "@/marketplace/catalog"
import { connectable, type Connectable } from "@/marketplace/connect-apps"
import { families, pages, type Family } from "@/marketplace/plugins-model"
import { PLANS } from "./plans-data"

/** Our own apps first, then the tabs named by what a person wants to get done. */
export const JOB_TABS = ["apps", "pictures", "make3d", "talk", "search", "files", "business", "models"] as const

export type JobTab = (typeof JOB_TABS)[number]

/** The shop window first, then Our apps and one tab for each job. */
export const MARKET_TABS = ["front", ...JOB_TABS] as const

export type MarketTab = (typeof MARKET_TABS)[number]

type PageID = (typeof pages)[number]["id"]

type PlanID = (typeof PLANS)[number]["item"]

/** One thing the Marketplace lists. Each of these belongs in exactly one tab. */
export type Listed =
  | { readonly kind: "family"; readonly id: Family["id"] }
  | { readonly kind: "page"; readonly id: PageID }
  | { readonly kind: "catalog"; readonly id: string }
  | { readonly kind: "app"; readonly id: Connectable["id"] }
  | { readonly kind: "addon"; readonly id: "driverho" }
  | { readonly kind: "plan"; readonly id: PlanID }
  | { readonly kind: "model" }
  | { readonly kind: "server" }

/** The listed things with a page of their own: a plugin, a connector, an app, or one of our parts. */
export type Thing = Extract<Listed, { kind: "family" | "page" | "catalog" | "app" | "addon" }>

/** Everything the Marketplace lists today, once each. */
export function listedThings(): Listed[] {
  return [
    ...families.map((item): Listed => ({ kind: "family", id: item.id })),
    ...pages.map((item): Listed => ({ kind: "page", id: item.id })),
    ...catalog.map((item): Listed => ({ kind: "catalog", id: item.id })),
    ...connectable.map((item): Listed => ({ kind: "app", id: item.id })),
    { kind: "addon", id: "driverho" },
    ...PLANS.map((item): Listed => ({ kind: "plan", id: item.item })),
    { kind: "model" },
    { kind: "server" },
  ]
}

const FAMILY_TAB = new Map<Family["id"], JobTab>([
  ["imagine", "pictures"],
  ["vision", "pictures"],
  ["shaperho", "make3d"],
  ["voice", "talk"],
  ["search", "search"],
])

const PAGE_TAB = new Map<PageID, JobTab>([
  ["deskrho", "business"],
  ["reviews", "business"],
])

const APP_TAB = new Map<Connectable["id"], JobTab>([
  ["gmail", "business"],
  ["calendar", "business"],
  ["drive", "files"],
  ["github", "files"],
  ["slack", "business"],
  ["canva", "pictures"],
])

// The catalogue's own words are about kinds; a person wants a job done. Every entry is named here, so a new one
// without a home fails the test rather than landing nowhere.
const CATALOG_TAB = new Map<string, JobTab>([
  ["context7", "search"],
  ["vercel", "business"],
  ["memory", "files"],
  ["sequential-thinking", "files"],
  ["telegram", "talk"],
  ["linear", "business"],
  ["notion", "files"],
  ["figma", "pictures"],
  ["sentry", "business"],
  ["stripe", "business"],
  ["superpowers", "files"],
  ["superpowers-skills", "files"],
  ["agents", "business"],
])

/** The one tab a listed thing belongs in; undefined when the catalogue grew a thing nobody has sorted yet. */
export function tabOf(item: Listed): JobTab | undefined {
  switch (item.kind) {
    case "family":
      return FAMILY_TAB.get(item.id)
    case "page":
      return PAGE_TAB.get(item.id)
    case "app":
      return APP_TAB.get(item.id)
    case "catalog":
      return CATALOG_TAB.get(item.id)
    case "addon":
      return "files"
    case "plan":
      return "business"
    case "model":
      return "models"
    case "server":
      return "business"
  }
}

/** The listed things of a tab, in the order they are listed. */
export function inTab(tab: JobTab, items: readonly Listed[] = listedThings()): Listed[] {
  return items.filter((item) => tabOf(item) === tab)
}

/** Where Back from a thing's page leads: the tab it was opened on, else the thing's own job. */
export const backTab = (item: Listed, panel: string): MarketTab => tabForPanel(panel) ?? tabOf(item)!

/** The words on a tab, in en.ts. */
export const tabKey = (tab: MarketTab) => (tab === "front" ? "openrho.market.everything" : `openrho.market.tab.${tab}`)

/** The tab a panel lights: itself for a job, the job it belongs to for a room of its own, none for anything else. */
export function tabForPanel(panel: string): MarketTab | undefined {
  if (panel === "front") return "front"

  const job = JOB_TABS.find((tab) => tab === panel)

  if (job) return job

  if (panel === "connectors") return "files"

  if (panel === "servers" || panel === "always-on" || panel === "plans" || panel === "addons") return "business"

  return undefined
}
