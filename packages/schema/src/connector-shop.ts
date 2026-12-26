export * as ConnectorShop from "./connector-shop.js"

/**
 * The connectors of our Marketplace that are ready with a sign-in and no more. The Marketplace page shows them with
 * pictures; an agent that misses one finds it here and offers it. `connector-shop.test.ts` in the app keeps the two alike.
 */
export interface Offer {
  readonly id: string
  readonly name: string
  /** What it does, in a person's words. */
  readonly line: string
  /** Its name in the settings. */
  readonly server: string
  readonly url: string
  /** What people call what it reaches. */
  readonly reaches: readonly string[]
  /** What using it costs, where it costs. */
  readonly cost?: string
  /** Who runs it, where that is neither us nor the app itself. */
  readonly privacy?: string
  /** Its tools on a connector that brings more than this one thing. */
  readonly tools?: readonly string[]
}

const rhobear = { server: "rhobear", url: "https://api.rhobear.ai/mcp" }

export const offers: readonly Offer[] = [
  {
    id: "composio",
    name: "Composio",
    line: "Your mail, calendar, files and more, one sign-in.",
    server: "composio",
    url: "https://connect.composio.dev/mcp",
    reaches: [
      ..."mail email gmail outlook inbox calendar events drive docs sheets files github gitlab slack discord canva notion".split(
        " ",
      ),
      ..."trello asana jira linear hubspot salesforce shopify stripe dropbox youtube reddit twitter linkedin whatsapp".split(
        " ",
      ),
    ],
    privacy: "Composio, not RHOBEAR, runs this. What is connected passes through its servers.",
  },
  {
    id: "zapier",
    name: "Zapier",
    line: "Ask once, and your Zapier steps run.",
    server: "zapier",
    url: "https://mcp.zapier.com/api/v1/connect",
    reaches: ["zap", "zaps", "automation", "mail", "calendar", "sheets", "crm"],
    privacy: "Zapier, not RHOBEAR, runs this. What is connected passes through its servers.",
  },
  {
    id: "search",
    name: "Search",
    line: "Answers you can check, from the web.",
    ...rhobear,
    tools: ["web_*"],
    cost: "Each search uses RHOBEAR credit.",
    reaches: ["web", "internet", "google", "news"],
  },
  {
    id: "imagine",
    name: "Imagine",
    line: "Your picture, no photo shoot.",
    ...rhobear,
    tools: ["image_*"],
    cost: "Each picture uses RHOBEAR credit.",
    reaches: ["picture", "image", "photo", "logo", "drawing"],
  },
  {
    id: "vision",
    name: "Vision",
    line: "Stop typing out screenshots and photos.",
    ...rhobear,
    tools: ["sight_*"],
    cost: "Each picture it reads uses RHOBEAR credit.",
    reaches: ["ocr", "screenshot", "scan"],
  },
  {
    id: "voice",
    name: "Voice",
    line: "Turns a recording into text.",
    ...rhobear,
    tools: ["speech_*", "voices_*"],
    cost: "Each minute of audio uses RHOBEAR credit.",
    reaches: ["audio", "transcript", "transcribe", "speech", "recording"],
  },
  {
    id: "shaperho",
    name: "ShapeRho 3D",
    line: "The part nobody sells? Design and print it.",
    ...rhobear,
    tools: ["shaperho_*"],
    cost: "Designing and checking is free. Building a part uses RHOBEAR credit.",
    reaches: ["3d", "print", "printer", "stl", "cad"],
  },
  {
    id: "linear",
    name: "Linear",
    line: "Issues kept up to date, without typing.",
    server: "market-linear",
    url: "https://mcp.linear.app/mcp",
    reaches: ["issues", "tickets", "tasks"],
  },
  {
    id: "notion",
    name: "Notion",
    line: "Find your pages without hunting.",
    server: "market-notion",
    url: "https://mcp.notion.com/mcp",
    reaches: ["pages", "notes", "wiki", "docs"],
  },
  {
    id: "figma",
    name: "Figma",
    line: "Build from your designs, no copying.",
    server: "market-figma",
    url: "https://mcp.figma.com/mcp",
    reaches: ["design", "designs", "mockup"],
  },
  {
    id: "context7",
    name: "Context7",
    line: "Code that follows today’s docs.",
    server: "market-context7",
    url: "https://mcp.context7.com/mcp",
    reaches: ["documentation", "docs", "libraries", "frameworks"],
  },
  {
    id: "sentry",
    name: "Sentry",
    line: "See why your app broke while you fix it.",
    server: "market-sentry",
    url: "https://mcp.sentry.dev/mcp",
    reaches: ["errors", "crashes", "logs"],
  },
  {
    id: "stripe",
    name: "Stripe",
    line: "Payments and refunds, no digging.",
    server: "market-stripe",
    url: "https://mcp.stripe.com",
    reaches: ["payments", "invoices", "customers", "refunds", "subscriptions"],
  },
  {
    id: "vercel",
    name: "Vercel",
    line: "Your live sites, without the dashboard.",
    server: "market-vercel",
    url: "https://mcp.vercel.com",
    reaches: ["deployments", "hosting", "websites", "logs"],
  },
]

const covers = (pattern: string, action: string) =>
  pattern.endsWith("*") ? action.startsWith(pattern.slice(0, -1)) : pattern === action

/** Whether the agent can use it: its server is set up, and where it is one of several there, no rule hides it. */
export const has = (
  offer: Offer,
  servers: ReadonlySet<string>,
  rules: readonly { readonly action: string; readonly effect: string }[],
) =>
  servers.has(offer.server) &&
  (offer.tools === undefined ||
    offer.tools.some((tool) => {
      const probe = `${offer.server}_${tool.replace("*", "probe")}`

      return rules.findLast((rule) => covers(rule.action, probe))?.effect !== "deny"
    }))

/** Best matches first; a word that is a name counts more than one it reaches. */
export function find(query: string | undefined) {
  const words = (query ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  if (words.length === 0) return offers

  return offers
    .map((offer) => {
      const text = `${offer.id} ${offer.name}`.toLowerCase()
      const near = new Set([...offer.reaches, ...offer.line.toLowerCase().split(/[^\p{L}\p{N}]+/u)])

      return {
        offer,
        score: words.reduce((sum, word) => sum + (text.includes(word) ? 3 : near.has(word) ? 1 : 0), 0),
      }
    })
    .filter((item) => item.score > 0)
    .toSorted((left, right) => right.score - left.score)
    .map((item) => item.offer)
}
