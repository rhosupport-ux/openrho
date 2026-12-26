import { expect, test } from "bun:test"
import type { ConfigEntry, McpServer } from "@openrho/client/promise"
import { catalog, serverName } from "@/marketplace/catalog"
import { connectorID, connectorName, pluginName, words, yourConnectors, yourPlugins } from "./yours"

const linear = { type: "remote" as const, url: "https://mcp.linear.app/mcp" }

const entries = [
  {
    type: "document",
    path: "/home/a/.config/rho/openrho.jsonc",
    writable: true,
    info: {
      mcp: { servers: { "market-linear": linear } },
      policies: [
        { action: "mcp.use", resource: "shop-db", effect: "deny" },
        { action: "plugin.use", resource: "@a/b@1.2.0", effect: "deny" },
      ],
      plugins: ["@a/b@1.2.0", "-*"],
    },
  },
  {
    type: "document",
    path: "/home/a/shop/openrho.json",
    info: { mcp: { servers: { "shop-db": { type: "local", command: ["npx", "db"] } } } },
  },
] as unknown as ConfigEntry[]

const servers = [
  { name: "market-linear", status: { status: "connected" }, tools: 24 },
  { name: "rhobear", status: { status: "connected" } },
  { name: "from-plugin", status: { status: "pending" } },
] as McpServer[]

test("lists what runs, what is off and what a plugin brings, each with its files", () => {
  const list = yourConnectors(entries, servers, ["rhobear"])
  expect(list.map((item) => [item.title, item.off, item.paths.length])).toEqual([
    ["From plugin", false, 0],
    ["Linear", false, 1],
    ["Shop db", true, 1],
  ])
  expect(list[2].paths[0]).toBe("/home/a/shop/openrho.json")
})

test("a plugin that is off stays in the list; a rule that takes one out is not a plugin", () => {
  expect(yourPlugins(entries, []).map((item) => [item.title, item.off])).toEqual([["@a/b", true]])
  expect(pluginName("/home/a/plugins/hello.ts")).toBe("hello.ts")
  expect(pluginName("openrho-notes")).toBe("openrho-notes")
})

test("a typed command keeps quoted words whole, and a name becomes one a rule can carry", () => {
  expect(words(`npx -y my-mcp "/home/my files" --a='b c'`)).toEqual([
    "npx",
    "-y",
    "my-mcp",
    "/home/my files",
    "--a=b c",
  ])
  expect(connectorID("  Shop Datenbank é! ")).toBe("shop-datenbank-e")
})

test("a connector is called by its maker's name, and one we do not know by its own", () => {
  expect(connectorName("family-calendar", undefined, { title: "Our days" })).toBe("Our days")
  expect(connectorName("family-calendar")).toBe("Family calendar")

  const known = catalog[0]!

  expect(connectorName(serverName(known), undefined, { title: "some-server" })).toBe(known.name)
})
