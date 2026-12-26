import { describe, expect, test } from "bun:test"
import { addedPublic, addPublicSheet, fromPublic, parseFound, publicName, publicUrl } from "./public-list"

const entry = {
  id: "com.acme/calendar",
  title: "Acme Calendar",
  description: "Books things.",
  category: "productivity-docs",
  url: "https://mcp.acme.com/mcp",
  publisher: "acme.com",
  verified: "domain",
}

describe("public plugin list", () => {
  test("asks for one page of a search in a category", () => {
    expect(publicUrl("  gmail ", "communication", 24)).toBe(
      "https://api.rhobear.ai/v1/catalog/plugins?limit=24&offset=24&q=gmail&category=communication",
    )
  })

  test("takes only well-formed https entries from the answer", () => {
    const found = parseFound({
      total: 9,
      next: 24,
      categories: [{ id: "communication", label: "Communication & Email", count: 3 }],
      items: [entry, { ...entry, id: "x/y", url: "http://plain.example" }, { id: 4 }, null],
    })

    expect(found?.next).toBe(24)
    expect(found?.items.map((item) => item.id)).toEqual(["com.acme/calendar"])
    expect(found?.categories).toEqual([{ id: "communication", label: "Communication & Email" }])
    expect(parseFound({ error: "catalog_unavailable" })).toBeUndefined()
  })

  test("names each server apart from ours and from each other, in letters a permission rule keeps", () => {
    const name = publicName("com.acme/calendar")
    expect(name).toMatch(/^pub_com_acme_calendar_[a-z0-9]+$/)
    expect(publicName("com.acme-calendar")).not.toBe(name)
    expect(publicName("rhobear").startsWith("pub_")).toBe(true)
    expect(publicName("a".repeat(300)).length).toBeLessThan(50)
    expect(fromPublic(parseFound({ total: 1, categories: [], items: [entry] })!.items[0]!)).toEqual({
      name: "Acme Calendar",
      server: name,
      url: "https://mcp.acme.com/mcp",
    })
  })

  test("says who made it and what it can see before adding", () => {
    const sheet = addPublicSheet(parseFound({ total: 1, categories: [], items: [entry] })!.items[0]!)
    expect(sheet.text).toBe(
      "Made by acme.com, not by RHOBEAR. It can see what your agent sends it. OpenRho asks before it uses any of its tools.",
    )
  })
  test("lists as added only what this page saves: its kind of name with its ask rule", () => {
    const server = publicName("com.acme/calendar")
    const url = "https://mcp.acme.com/mcp"
    const rules = [
      { action: `${server}_*`, effect: "ask" },
      { action: "pub_mine_*", effect: "ask" },
    ]
    const servers = { [server]: { url }, pub_mine: { url }, [publicName("x/y")]: { url } }
    expect(addedPublic(servers, rules)).toEqual([{ name: "mcp.acme.com", server, url }])
  })
})
