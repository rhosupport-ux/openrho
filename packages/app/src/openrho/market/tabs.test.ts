import { expect, test } from "bun:test"
import { catalog } from "@/marketplace/catalog"
import { connectable } from "@/marketplace/connect-apps"
import { dict } from "@/runtime/i18n/en"
import { families, pages } from "@/marketplace/plugins-model"
import { PLANS } from "./plans-data"
import { backTab, JOB_TABS, listedThings, MARKET_TABS, tabForPanel, tabKey, tabOf, type Listed } from "./tabs"

/** What a listed thing is called, for the failure messages: "family:imagine", "model". */
const name = (item: Listed) => {
  switch (item.kind) {
    case "family":
    case "page":
    case "catalog":
    case "app":
    case "addon":
    case "plan":
      return `${item.kind}:${item.id}`
    case "model":
    case "server":
      return item.kind
  }
}

test("the tabs are our apps and the jobs a person has, and the shop window comes first", () => {
  expect([...JOB_TABS]).toEqual(["apps", "pictures", "make3d", "talk", "search", "files", "business", "models"])
  expect(tabKey("front")).toBe("openrho.market.everything")
  expect(tabKey("files")).toBe("openrho.market.tab.files")
})

test("every job tab has the lead line its page reads", () => {
  for (const tab of JOB_TABS) {
    // SAFETY: JOB_TABS names the keys jobs.tsx reads, and the dictionary is checked for each one.
    const key = `openrho.market.jobs.${tab}.lead` as keyof typeof dict
    expect(dict[key]).toBeString()
  }
})

test("every listed thing lands in exactly one tab", () => {
  const items = listedThings()

  expect(items.length).toBeGreaterThan(0)
  expect(new Set(items.map(name)).size).toBe(items.length)

  const tabs = items.map((item) => tabOf(item))
  expect(tabs.every((tab) => tab !== undefined && JOB_TABS.includes(tab))).toBe(true)

  // Each thing is in the tab it says, once: the parts add up to the whole.
  const grouped = JOB_TABS.flatMap((tab) => items.filter((item) => tabOf(item) === tab))
  expect(grouped.map(name).sort()).toEqual(items.map(name).sort())
})

test("the sort follows what a person wants to do, not the kind of thing", () => {
  const tab = (item: Listed) => tabOf(item)

  expect(tab({ kind: "family", id: "imagine" })).toBe("pictures")
  expect(tab({ kind: "family", id: "vision" })).toBe("pictures")
  expect(tab({ kind: "family", id: "shaperho" })).toBe("make3d")
  expect(tab({ kind: "family", id: "voice" })).toBe("talk")
  expect(tab({ kind: "family", id: "search" })).toBe("search")
  expect(tab({ kind: "page", id: "deskrho" })).toBe("business")
  expect(tab({ kind: "page", id: "reviews" })).toBe("business")
  expect(tab({ kind: "catalog", id: "notion" })).toBe("files")
  expect(tab({ kind: "catalog", id: "linear" })).toBe("business")
  expect(tab({ kind: "catalog", id: "figma" })).toBe("pictures")
  expect(tab({ kind: "catalog", id: "telegram" })).toBe("talk")
  expect(tab({ kind: "app", id: "drive" })).toBe("files")
  expect(tab({ kind: "app", id: "gmail" })).toBe("business")
  expect(tab({ kind: "app", id: "canva" })).toBe("pictures")
  expect(tab({ kind: "addon", id: "driverho" })).toBe("files")
  expect(tab({ kind: "plan", id: "tokens_pro" })).toBe("business")
  expect(tab({ kind: "model" })).toBe("models")
  expect(tab({ kind: "server" })).toBe("business")
})

test("every family, page, catalog entry, app and plan the marketplace holds is in the sort", () => {
  const items = listedThings()

  const has = (kind: Listed["kind"], id: string) =>
    items.some((item) => item.kind === kind && "id" in item && item.id === id)

  for (const item of families) expect(has("family", item.id)).toBe(true)

  for (const item of pages) expect(has("page", item.id)).toBe(true)

  for (const item of catalog) expect(has("catalog", item.id)).toBe(true)

  for (const item of connectable) expect(has("app", item.id)).toBe(true)

  for (const item of PLANS) expect(has("plan", item.item)).toBe(true)
})

test("each job tab has something to show, and a room of its own lights the job it belongs to", () => {
  // Our apps is filled from brand/apps.ts and checked in our-apps.test.ts.
  for (const tab of JOB_TABS.filter((id) => id !== "apps"))
    expect(listedThings().some((item) => tabOf(item) === tab)).toBe(true)

  expect(tabForPanel("front")).toBe("front")
  expect(tabForPanel("pictures")).toBe("pictures")
  expect(tabForPanel("business")).toBe("business")
  expect(tabForPanel("connectors")).toBe("files")
  expect(tabForPanel("servers")).toBe("business")
  expect(tabForPanel("always-on")).toBe("business")
  expect(tabForPanel("plans")).toBe("business")
  expect(tabForPanel("addons")).toBe("business")
  expect(tabForPanel("keys")).toBeUndefined()
})

test("Back names the place it returns to: the shop window when the thing was opened there", () => {
  const item: Listed = { kind: "family", id: "imagine" }

  expect(backTab(item, "front")).toBe("front")
  expect(backTab(item, tabOf(item)!)).toBe(tabOf(item)!)
  expect(backTab(item, "not-a-tab")).toBe(tabOf(item)!)
})

// They stand on one row at 1000 wide only while they stay short; the long sentence is the heading inside a tab.
test("the tab words are short", () => {
  const english = new Map(Object.entries(dict))

  expect(MARKET_TABS.map((tab) => english.get(tabKey(tab)))).toEqual(
    "Everything, Our apps, Pictures, 3D, Voice, Search, Files, Business, Models".split(", "),
  )
})
