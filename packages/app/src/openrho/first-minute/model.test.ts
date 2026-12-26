import { expect, test } from "bun:test"
import type { ServerOffer } from "@/servers/marketplace/catalog"
import { CONNECTORS, connectorServers, connectorsFor, found, sizes, stepsFor } from "./model"

test("the introduction keeps the reference order, and nobody lands in pairing", () => {
  expect(stepsFor({ server: true, found: true })).toEqual([
    "work",
    "capabilities",
    "models",
    "privacy",
    "hands",
    "home",
    "start",
    "bring",
    "guard",
    "ready",
  ])
  expect(stepsFor({ server: true, found: false })).toEqual([
    "work",
    "capabilities",
    "models",
    "privacy",
    "hands",
    "home",
    "start",
    "guard",
    "ready",
  ])
  expect(stepsFor({ server: false, found: true })).toEqual([
    "work",
    "capabilities",
    "models",
    "privacy",
    "home",
    "ready",
  ])
})

test("the counts are the scan's own, and an app with no chats is not listed", () => {
  const session = (harness: "claude" | "codex", id: string) => ({ harness, id })
  expect(found([session("claude", "a"), session("claude", "b")])).toEqual([{ harness: "claude", ids: ["a", "b"] }])
  expect(found([])).toEqual([])
})

test("nothing is picked beforehand, and each account is saved only once", () => {
  expect(CONNECTORS.every((row) => !row.picked)).toBe(true)
  expect(connectorServers(["imagine", "search", "voice", "gmail", "calendar", "drive", "github"])).toEqual({
    rhobear: { type: "remote", url: "https://api.rhobear.ai/mcp" },
    composio: { type: "remote", url: "https://connect.composio.dev/mcp" },
  })
  expect(connectorServers([])).toEqual({})
})

test("DeskRho has its own page to buy on, so it is never saved as a connector", () => {
  expect(CONNECTORS.find((row) => row.id === "deskrho")).toMatchObject({ page: true, paid: true })
  expect(connectorServers(["deskrho"])).toEqual({})
})

test("server sizes carry the cheapest live price that can be bought, and none is made up", () => {
  // SAFETY: sizes() reads only these five fields.
  const offer = (id: string, memoryGb: number, priceMonthly: number, orderable = true) =>
    ({ id, memoryGb, priceMonthly, orderable, inStock: true }) as ServerOffer

  expect(sizes([offer("a", 2, 12), offer("b", 2, 8.99), offer("c", 4, 5, false), offer("d", 8, 34.99)])).toEqual([
    { memoryGb: 2, id: "b", priceMonthly: 8.99 },
    { memoryGb: 8, id: "d", priceMonthly: 34.99 },
  ])
  expect(sizes([])).toEqual([])
})

test("the connectors that fit the work stand first, and none is lost", () => {
  expect(connectorsFor("maker")[0]?.id).toBe("shaperho")
  const owner = connectorsFor("business_owner")
  expect(owner[0]?.id).toBe("deskrho")
  expect(
    owner
      .filter((row) => row.group === "common")
      .slice(0, 2)
      .map((row) => row.id),
  ).toEqual(["gmail", "calendar"])
  expect(connectorsFor("creator").toSorted((a, b) => a.id.localeCompare(b.id))).toEqual(
    CONNECTORS.toSorted((a, b) => a.id.localeCompare(b.id)),
  )
  expect(connectorsFor("other")).toEqual([...CONNECTORS])
  expect(connectorsFor(null)).toEqual([...CONNECTORS])
})

// The slide opens a heading at every change of group, so a group that comes apart is named twice.
test("each group of connectors stands in one run, whatever the work", () => {
  for (const role of [
    "developer",
    "designer",
    "student",
    "educator",
    "maker",
    "game_maker",
    "business_owner",
    "creator",
    "other",
  ] as const) {
    const groups = connectorsFor(role).map((row) => row.group)

    expect(groups.filter((group, index) => group !== groups[index - 1])).toEqual(["ours", "common"])
  }
})
