import type { roles } from "@openrho/schema/rho-profile"
import { canBuy, type ServerOffer } from "@/servers/marketplace/catalog"

export type Role = keyof typeof roles

export const INTRO_STEPS = ["work", "capabilities", "models", "privacy", "hands", "home"] as const

export const STEPS = [...INTRO_STEPS, "start", "bring", "guard", "ready"] as const

export type Step = (typeof STEPS)[number]

/** Bring needs something to bring. The model doors and connectors need this app's server. */
export const stepsFor = (has: { server: boolean; found: boolean }) =>
  STEPS.filter((step) => {
    if (step === "bring") return has.server && has.found

    if (step === "hands" || step === "start" || step === "guard") return has.server

    return true
  })

export type Harness = "claude" | "codex"

/** The chats other apps left on this computer, per app, as the server's scan found them. */
export const found = (sessions: readonly { harness: Harness; id: string }[]) =>
  (["claude", "codex"] as const).flatMap((harness) => {
    const ids = sessions.flatMap((row) => (row.harness === harness ? [row.id] : []))

    return ids.length ? [{ harness, ids }] : []
  })

const RHOBEAR_MCP = "https://api.rhobear.ai/mcp"

const COMPOSIO_MCP = "https://connect.composio.dev/mcp"

type Connector = {
  id: string
  name: string
  group: "ours" | "common"
  url: string
  /** RHOBEAR's own paid tools share one connector and one sign-in. */
  ours?: true
  /** Its results can cost money, so it is never ticked for the person. */
  paid?: true
  /** Bought on its own page: its tick opens that, and nothing is saved here. */
  page?: true
  /** The reference starts with an empty tick list. */
  picked?: false
}

const LISTED = [
  { id: "imagine", name: "Imagine", group: "ours", url: RHOBEAR_MCP, ours: true, paid: true },
  { id: "search", name: "Search", group: "ours", url: RHOBEAR_MCP, ours: true, paid: true },
  { id: "voice", name: "Voice", group: "ours", url: RHOBEAR_MCP, ours: true, paid: true },
  { id: "shaperho", name: "ShapeRho", group: "ours", url: RHOBEAR_MCP, ours: true, paid: true },
  {
    id: "deskrho",
    name: "DeskRho",
    group: "ours",
    url: "https://rhobear.ai/deskrho",
    ours: true,
    paid: true,
    page: true,
  },
  { id: "gmail", name: "Gmail", group: "common", url: COMPOSIO_MCP },
  { id: "calendar", name: "Calendar", group: "common", url: COMPOSIO_MCP },
  { id: "drive", name: "Drive", group: "common", url: COMPOSIO_MCP },
  { id: "github", name: "GitHub", group: "common", url: COMPOSIO_MCP },
] as const satisfies readonly Connector[]

export type ConnectorID = (typeof LISTED)[number]["id"]

export const CONNECTORS: readonly (Connector & { id: ConnectorID })[] = LISTED

/** What each kind of work reaches for first. */
const FIRST: Partial<Record<Role, readonly ConnectorID[]>> = {
  developer: ["search", "github"],
  designer: ["imagine", "drive"],
  student: ["search", "drive", "calendar"],
  educator: ["imagine", "search", "drive", "calendar"],
  maker: ["shaperho", "imagine"],
  game_maker: ["imagine", "shaperho", "github"],
  business_owner: ["deskrho", "gmail", "calendar"],
  creator: ["imagine", "voice", "drive"],
}

/** RHOBEAR's own, then the common ones, the fitting ones first in each. Nothing is ticked and nothing is left out. */
export const connectorsFor = (role?: Role | null) => {
  const first = (role && FIRST[role]) ?? []
  const place = (id: ConnectorID) => (first.includes(id) ? first.indexOf(id) : first.length)

  return CONNECTORS.toSorted(
    (a, b) => Number(a.group !== "ours") - Number(b.group !== "ours") || place(a.id) - place(b.id),
  )
}

/** The last tile of a group with an odd count has its row to itself. */
export const fillsRow = (rows: readonly Connector[], index: number) =>
  rows[index + 1]?.group !== rows[index]?.group &&
  rows.filter((row) => row.group === rows[index]?.group).length % 2 === 1

/** The account each tick belongs to. Several tools share RHOBEAR, and the common four share Composio. */
export const savedName = (id: ConnectorID) => {
  const row = CONNECTORS.find((item) => item.id === id)

  if (row?.ours) return "rhobear"

  return row?.group === "common" ? "composio" : id
}

/** What the ticked connectors add to the settings file. */
export const connectorServers = (ids: readonly ConnectorID[]) =>
  Object.fromEntries(
    CONNECTORS.flatMap((row) =>
      ids.includes(row.id) && !row.page ? [[savedName(row.id), { type: "remote" as const, url: row.url }]] : [],
    ),
  )

const SIZES = [2, 4, 8] as const

/** The cheapest server on sale now at each size, from the live catalog. A size nobody sells today is left out. */
export const sizes = (offers: readonly ServerOffer[]) =>
  SIZES.flatMap((memoryGb) => {
    const cheapest = offers
      .filter((row) => row.memoryGb === memoryGb && canBuy(row))
      .toSorted((a, b) => a.priceMonthly - b.priceMonthly)[0]

    return cheapest ? [{ memoryGb, id: cheapest.id, priceMonthly: cheapest.priceMonthly }] : []
  })
