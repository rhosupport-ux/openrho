import { goesTo } from "../openrho/goes-to"
import { runtimeConfig, serverName, type Listing } from "./catalog"
import type { ConnectState, Patch, Server } from "./connect-apps"

/** RHOBEAR's own connector. Each of our cards is one family of its tools. */
export const connector: Server = { name: "RHOBEAR", server: "rhobear", url: "https://api.rhobear.ai/mcp" }

export type Family = {
  id: "search" | "imagine" | "vision" | "voice" | "shaperho"
  name: string
  line: string
  price: string
  /** Tool names on the connector, as permission actions without the server's prefix. */
  tools: string[]
  cost: string
}

// A card is here only after one of its tools answered a real call on the live connector.
export const families: Family[] = [
  {
    id: "search",
    name: "Search",
    line: "Answers you can check, from the web.",
    price: "Uses credit",
    tools: ["web_*"],
    cost: "Each search uses your RHOBEAR credit.",
  },
  {
    id: "imagine",
    name: "Imagine",
    line: "Your picture, no photo shoot.",
    price: "Uses credit",
    tools: ["image_*"],
    cost: "Each picture uses your RHOBEAR credit.",
  },
  {
    id: "vision",
    name: "Vision",
    line: "Stop typing out screenshots and photos.",
    price: "Uses credit",
    tools: ["sight_*"],
    cost: "Each picture it reads uses your RHOBEAR credit.",
  },
  {
    id: "voice",
    name: "Voice",
    line: "Turns a recording into text.",
    price: "Uses credit, by the minute",
    tools: ["speech_*", "voices_*"],
    cost: "Each minute of audio uses your RHOBEAR credit.",
  },
  {
    id: "shaperho",
    name: "ShapeRho 3D",
    line: "The part nobody sells? Design and print it.",
    price: "Builds use credit",
    tools: ["shaperho_*"],
    cost: "Designing and checking is free. Building a part from a sentence or a photo uses your RHOBEAR credit.",
  },
]

const rule = (action: string, effect: "ask" | "deny") => ({ action, resource: "*", effect })

/**
 * The settings for exactly these families. Rules are last-match-wins and a patched rule goes last: everything on the
 * connector is hidden from the model, then what was added is opened, each call asking first. With none left, the
 * server goes and a last rule undoes the hiding.
 */
export function familiesPatch(on: Family[]): Patch & { permissions: NonNullable<Patch["permissions"]> } {
  const prefix = connector.server + "_"

  if (!on.length) return { mcp: { servers: { [connector.server]: null } }, permissions: [rule(prefix + "*", "ask")] }

  return {
    mcp: { servers: { [connector.server]: { type: "remote", url: connector.url } } },
    permissions: [
      rule(prefix + "*", "deny"),
      rule(prefix + "mcp_usage", "ask"),
      ...on.flatMap((family) => family.tools.map((tool) => rule(prefix + tool, "ask"))),
    ],
  }
}

const covers = (pattern: string, action: string) =>
  pattern.endsWith("*") ? action.startsWith(pattern.slice(0, -1)) : pattern === action

/** The families with any tool the saved rules leave open to the model. */
export function familiesOn(rules: readonly { action: string; effect: string }[]) {
  return families.filter((family) =>
    family.tools.some((tool) => {
      const probe = `${connector.server}_${tool.replace("*", "probe")}`

      return rules.findLast((entry) => covers(entry.action, probe))?.effect !== "deny"
    }),
  )
}

type Document = {
  writable?: boolean
  info: {
    mcp?: { servers?: Readonly<Record<string, { type?: string }>> }
    permissions?: readonly { action: string; effect: string }[]
  }
}

/**
 * `added` is what the model can use here, from every settings file, lowest priority first. `written` is what the file
 * we save to says. Saves build on `written`, so a project's rules never move there.
 */
export function readFamilies(documents: readonly Document[]) {
  const own = documents.find((entry) => entry.writable && entry.info.mcp?.servers?.[connector.server])

  return {
    added: familiesOn(documents.flatMap((entry) => entry.info.permissions ?? [])),
    written: own ? familiesOn(own.info.permissions ?? []) : [],
  }
}

/** Ours that are bought on their own page, not added here. Prices as those pages state them. */
export const pages = [
  {
    id: "deskrho",
    name: "DeskRho",
    line: "It calls you when it needs a yes.",
    price: "$29 a month",
    url: "https://rhobear.ai/deskrho",
  },
  {
    id: "reviews",
    name: "Reviews",
    line: "Catch bugs before customers do.",
    price: "$19 a month",
    url: "https://rhobear.ai/reviews",
  },
] as const

/** `hosted` and `local` are saved to the settings, `steps` is set up by hand. */
export const kindOf = (item: Listing) => (item.url ? "hosted" : runtimeConfig(item) ? "local" : "steps")

export const hostedApp = (item: Listing): Server => ({ name: item.name, server: serverName(item), url: item.url! })

export function addSheet(item: Listing) {
  const kind = kindOf(item)

  if (kind === "steps")
    return {
      title: `${item.name} takes a few steps`,
      text: `It isn’t one click yet. ${item.author}’s own steps open in your browser.`,
      confirm: goesTo("Show me the steps", item.source),
    }

  return {
    title: `Add ${item.name}?`,
    text:
      kind === "local"
        ? "This one runs on your computer and needs Node.js. It is saved with your other connectors."
        : item.open
          ? `It needs no account. What your agent looks up is sent to ${item.author}.`
          : `${item.author} will ask you to sign in. It can see and change what your account allows. OpenRho reads by itself and asks before it changes anything.`,
    confirm: `Add ${item.name}`,
  }
}

const buttons: Record<ConnectState, string> = {
  off: "Add",
  "sign-in": "Sign in",
  failed: "Try again",
  pending: "Adding…",
  connected: "Added",
  taken: "Name in use",
}

export const button = (state: ConnectState) => buttons[state]
