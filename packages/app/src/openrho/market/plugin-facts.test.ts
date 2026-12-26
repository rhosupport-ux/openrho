import { expect, test } from "bun:test"
import { catalog } from "@/marketplace/catalog"
import { apps, connectable } from "@/marketplace/connect-apps"
import { families, pages } from "@/marketplace/plugins-model"
import { dict } from "@/runtime/i18n/en"
import { actOf, factsOf, pickedConnectors, saysAdded, stateOf, yourAppOf } from "./plugin-facts"
import { listedThings, type Thing } from "./tabs"

// SAFETY: this translator accepts exactly the keys and interpolation parameters factsOf reads.
const t = ((key: string, params: Record<string, string | number> = {}) =>
  dict[key as keyof typeof dict].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]))) as Parameters<
  typeof factsOf
>[1]

const facts = (item: Thing) => factsOf(item, t)

test("our products say what they do, what they reach and what they cost, from the data", () => {
  expect(facts({ kind: "family", id: "imagine" })).toEqual({
    name: "Imagine",
    does: "Your picture, no photo shoot.",
    reach: "api.rhobear.ai",
    price: "Uses credit",
    note: "Each picture uses your RHOBEAR credit.",
  })

  expect(actOf({ kind: "family", id: "imagine" })).toEqual({
    type: "family",
    family: families.find((item) => item.id === "imagine")!,
  })
})

test("a product bought on its own page has its price and its address, and no invented reach", () => {
  expect(facts({ kind: "page", id: "deskrho" })).toEqual({
    name: "DeskRho",
    does: "It calls you when it needs a yes.",
    price: "$29 a month",
  })

  expect(actOf({ kind: "page", id: "deskrho" })).toEqual({ type: "see", at: "https://rhobear.ai/deskrho" })
})

test("a hosted connector reaches its own address; a local one has no address to show", () => {
  expect(facts({ kind: "catalog", id: "linear" })).toEqual({
    name: "Linear",
    does: "Issues kept up to date, without typing.",
    reach: "mcp.linear.app",
    note: "Made by Linear",
  })

  const hosted = actOf({ kind: "catalog", id: "linear" })
  expect(hosted.type).toBe("hosted")

  if (hosted.type === "hosted") expect(hosted.app.server).toBe("market-linear")

  expect(facts({ kind: "catalog", id: "memory" })).toEqual({
    name: "Memory",
    does: "Never explain yourself twice.",
    note: "Made by Model Context Protocol",
  })

  expect(actOf({ kind: "catalog", id: "memory" }).type).toBe("local")
})

test("a connector that takes steps says where the steps are; one we cannot add yet is locked", () => {
  const steps = actOf({ kind: "catalog", id: "telegram" })
  expect(steps.type).toBe("steps")

  if (steps.type === "steps") expect(steps.at).toBe(catalog.find((item) => item.id === "telegram")!.source)

  const locked = actOf({ kind: "catalog", id: "superpowers" })
  expect(locked.type).toBe("locked")

  if (locked.type === "locked") expect(locked.at).toBe(catalog.find((item) => item.id === "superpowers")!.source)
})

test("an app says what it reaches, through whose servers, and nothing about a price we do not know", () => {
  expect(facts({ kind: "app", id: "drive" })).toEqual({
    name: "Google Drive",
    does: "Reaches your files.",
    reach: "connect.composio.dev",
    note: apps[0].privacy,
  })

  const app = actOf({ kind: "app", id: "drive" })
  expect(app.type).toBe("app")

  if (app.type === "app") expect(app.app.server).toBe("composio")
})

test("our part on this computer is free, and opens where it is managed", () => {
  expect(facts({ kind: "addon", id: "driverho" })).toEqual({
    name: "DriveRho",
    does: "Hand it the boring part.",
    price: "Free. Pro: $20 once, or $5 a month",
  })

  expect(actOf({ kind: "addon", id: "driverho" })).toEqual({ type: "drive" })
})

test("the Connectors search finds a bundled connector by name, and leaves out the ones already added", () => {
  expect(pickedConnectors("notion", () => false).map((item) => item.name)).toEqual(["Notion"])
  expect(pickedConnectors("linear", () => false).map((item) => item.name)).toEqual(["Linear"])
  expect(pickedConnectors("notion", (server) => server === "market-notion")).toEqual([])
})

test("nothing listed is given a fact the data does not hold", () => {
  const things = listedThings().filter(
    (item): item is Thing => item.kind !== "model" && item.kind !== "server" && item.kind !== "plan",
  )

  expect(things.length).toBe(families.length + pages.length + catalog.length + connectable.length + 1)

  for (const item of things) {
    const shown = facts(item)
    expect(shown.name.length).toBeGreaterThan(0)
    expect(shown.does.length).toBeGreaterThan(0)

    // No catalogue entry has a price in its data, so none is shown.
    if (item.kind === "catalog") expect(shown.price).toBeUndefined()
  }
})

test("a page shows the live price the front card shows", () => {
  const models = [
    {
      id: "image-default",
      name: "FLUX",
      maker: "Black Forest Labs",
      inputPerM: null,
      outputPerM: null,
      unitPrice: 0.026,
      unit: "request (3 images)",
      context: null,
    },
  ]

  expect(factsOf({ kind: "family", id: "imagine" }, t, models).price).toBe("$0.026 for 3 pictures")
  expect(facts({ kind: "family", id: "voice" }).price).toBe("Uses credit, by the minute")
  expect(facts({ kind: "addon", id: "driverho" }).price).toBe("Free. Pro: $20 once, or $5 a month")
})

test("Figma says not yet, and the Connectors search does not offer it", () => {
  expect(actOf({ kind: "catalog", id: "figma" }).type).toBe("locked")
  expect(pickedConnectors("figma", () => false)).toEqual([])
})

test("only a connection that works says Added", () => {
  expect(saysAdded("connected")).toBe(true)

  for (const state of ["off", "pending", "sign-in", "failed", "taken", undefined] as const)
    expect(saysAdded(state)).toBe(false)
})

test("the pay box does not promise that nobody has to sign in", () => {
  expect(dict["openrho.buy.body"]).toContain("sign in first")
})

test("an app is connected when the app says so, not when the service behind it is signed in", () => {
  // SAFETY: an app's state reads only these two.
  const runtime = (gmail: "off" | "connected", service: "connected" | "taken") =>
    ({
      state: () => service,
      apps: { state: (app: { slug: string }) => (app.slug === "gmail" ? gmail : "off") },
    }) as never

  expect(stateOf({ kind: "app", id: "gmail" }, runtime("off", "connected"))).toBe("off")
  expect(stateOf({ kind: "app", id: "gmail" }, runtime("connected", "connected"))).toBe("connected")
  expect(stateOf({ kind: "app", id: "drive" }, runtime("connected", "connected"))).toBe("off")
  expect(stateOf({ kind: "app", id: "gmail" }, runtime("off", "taken"))).toBe("taken")

  // Every app of the job tabs has its card.
  expect(connectable.map((item) => yourAppOf(item.id)?.name)).toEqual(connectable.map((item) => item.name))
})
