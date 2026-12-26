import { expect, test } from "bun:test"
import { catalog, filterCatalog, runtimeConfig, topics } from "./catalog"

test("catalog search is case insensitive and combines with a topic", () => {
  expect(filterCatalog("MEMORY", "AI, Memory & Agents").map((item) => item.id)).toEqual(["memory"])
  expect(filterCatalog("memory", "Design & Media")).toEqual([])
  expect(filterCatalog("  ")).toEqual(catalog)
  expect(topics).toContain("Developer Tools")
})

test("every listing says what it does in one plain line", () => {
  for (const item of catalog) {
    expect(item.line.length).toBeGreaterThan(10)
    expect(item.line.length).toBeLessThan(70)
    expect(item.line).not.toMatch(/MCP|runtime|pinned/i)
  }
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
      expect(new URL(item.source).hostname.split(".").slice(-2)).toEqual(
        new URL(item.url).hostname.split(".").slice(-2),
      )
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
  expect(runtimeConfig(item)).toEqual({ type: "remote", url: "https://mcp.linear.app/mcp", disabled: true })
})

test("MCP config uses an exact package version and starts disabled", () => {
  const item = catalog.find((entry) => entry.id === "memory")!
  expect(runtimeConfig(item)).toEqual({
    type: "local",
    command: ["npx", "-y", "@modelcontextprotocol/server-memory@" + item.version],
    disabled: true,
  })
  expect(runtimeConfig(catalog.find((entry) => entry.category === "Plugins")!)).toBeUndefined()
})
