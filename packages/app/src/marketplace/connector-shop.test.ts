import { expect, test } from "bun:test"
import { ConnectorShop } from "@openrho/schema/connector-shop"
import { catalog, serverName } from "./catalog"
import { apps } from "./connect-apps"
import { connector, families, familiesPatch } from "./plugins-model"

const plain = (offer: { id: string; name: string; server: string; url: string }) => ({
  id: offer.id,
  name: offer.name,
  server: offer.server,
  url: offer.url,
})

test("what an agent can add is what the Marketplace page shows", () => {
  expect(ConnectorShop.offers.map(plain)).toEqual([
    ...apps.map((app) => ({ id: app.server, name: app.name, server: app.server, url: app.url })),
    ...families.map((family) => ({ id: family.id, name: family.name, server: connector.server, url: connector.url })),
    ...catalog
      .filter((item) => item.category === "MCP servers" && item.url)
      .map((item) => ({ id: item.id, name: item.name, server: serverName(item), url: item.url! })),
  ])
})

test("one family added leaves the others to be found", () => {
  const { permissions } = familiesPatch(families.filter((family) => family.id === "search"))
  const servers = new Set([connector.server])
  const here = ConnectorShop.offers.filter((offer) => ConnectorShop.has(offer, servers, permissions))

  expect(here.map((offer) => offer.id)).toEqual(["search"])
})

test("a person's word finds the right one first", () => {
  expect(ConnectorShop.find("gmail")[0].id).toBe("composio")
  expect(ConnectorShop.find("my mail")[0].id).toBe("composio")
  expect(ConnectorShop.find("Notion pages")[0].id).toBe("notion")
  expect(ConnectorShop.find("stripe payments")[0].id).toBe("stripe")
  expect(ConnectorShop.find("weather balloon")).toEqual([])
  expect(ConnectorShop.find(undefined)).toHaveLength(ConnectorShop.offers.length)
})
