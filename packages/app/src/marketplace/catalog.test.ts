import { expect, test } from "bun:test"
import { catalog, filterCatalog, configSnippet, hostedIntegrationID } from "./catalog"

test("catalog search is case insensitive and combines with category", () => {
  expect(filterCatalog("MEMORY", "MCP servers").map((item) => item.id)).toEqual(["memory"])
  expect(filterCatalog("memory", "Plugins")).toEqual([])
  expect(filterCatalog("  ", "All")).toEqual(catalog)
})

test("every listing has attribution, source and an exact version", () => {
  expect(new Set(catalog.map((item) => item.id)).size).toBe(catalog.length)
  for (const item of catalog) {
    expect(item.author).not.toBe("")
    expect(item.license).not.toBe("")
    if (item.url) {
      // A vendor-hosted server: no package to pin, so the listing names the vendor's endpoint and its own docs.
      expect(item.category).toBe("MCP servers")
      expect(item.url).toMatch(/^https:\/\//)
      expect(new URL(item.source).hostname.split(".").slice(-2)).toEqual(new URL(item.url).hostname.split(".").slice(-2))
      expect(item.version).toBeUndefined()
      expect(item.package).toBeUndefined()
      continue
    }
    expect(item.source).toMatch(/^https:\/\/github\.com\//)
    expect(item.version).toMatch(/^(\d+\.\d+\.\d+|[a-f0-9]{40})$/)
  }
})

test("hosted MCP listings add a disabled remote entry for the vendor's endpoint", () => {
  const item = catalog.find((entry) => entry.id === "linear")!
  expect(JSON.parse(configSnippet(item)!)).toEqual({
    mcp: { servers: { "market-linear": { type: "remote", url: "https://mcp.linear.app/mcp", disabled: true } } },
  })
  expect(filterCatalog("linear", "MCP servers").map((entry) => entry.id)).toEqual(["linear"])
})

test("MCP config uses an exact package version and starts disabled", () => {
  const item = catalog.find((entry) => entry.id === "memory")!
  expect(JSON.parse(configSnippet(item)!)).toEqual({
    mcp: { servers: { "market-memory": { type: "local", command: ["npx", "-y", "@modelcontextprotocol/server-memory@" + item.version], disabled: true } } },
  })
  expect(configSnippet(catalog.find((entry) => entry.category === "Plugins")!)).toBeUndefined()
})

test("a hosted listing's credential ID matches the one the runtime assigns to its entry", async () => {
  // Observed from a real rho server after Marketplace added Linear (core/src/mcp/index.ts: "mcp_" + sha1(name NUL url)).
  expect(await hostedIntegrationID(catalog.find((entry) => entry.id === "linear")!)).toBe("mcp_ddb119be761835ac")
  expect(await hostedIntegrationID(catalog.find((entry) => entry.id === "memory")!)).toBeUndefined()
})
