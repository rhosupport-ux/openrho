import { describe, expect, test } from "bun:test"
import { normalizeBasePath, stripBasePath, withBasePath } from "./base-path"

describe("normalizeBasePath", () => {
  test("is empty at the root", () => {
    expect(normalizeBasePath(undefined)).toBe("")
    expect(normalizeBasePath("/")).toBe("")
    expect(normalizeBasePath("")).toBe("")
  })

  test("has a leading slash and no trailing slash", () => {
    expect(normalizeBasePath("/openrho/")).toBe("/openrho")
    expect(normalizeBasePath("openrho")).toBe("/openrho")
    expect(normalizeBasePath("//a/b//")).toBe("/a/b")
  })
})

describe("withBasePath", () => {
  test("leaves paths alone at the root", () => {
    expect(withBasePath("/new-session?x=1", "")).toBe("/new-session?x=1")
  })

  test("prefixes paths with the base", () => {
    expect(withBasePath("/", "/openrho")).toBe("/openrho/")
    expect(withBasePath("/server/a/session/b#m", "/openrho")).toBe("/openrho/server/a/session/b#m")
  })
})

describe("stripBasePath", () => {
  test("leaves paths alone at the root", () => {
    expect(stripBasePath("/new-session", "")).toBe("/new-session")
  })

  test("removes the base", () => {
    expect(stripBasePath("/openrho", "/openrho")).toBe("/")
    expect(stripBasePath("/openrho/", "/openrho")).toBe("/")
    expect(stripBasePath("/openrho?draftId=1", "/openrho")).toBe("/?draftId=1")
    expect(stripBasePath("/openrho/new-session#top", "/openrho")).toBe("/new-session#top")
  })

  test("keeps paths outside the base", () => {
    expect(stripBasePath("/openrho-other/x", "/openrho")).toBe("/openrho-other/x")
    expect(stripBasePath("/elsewhere", "/openrho")).toBe("/elsewhere")
  })

  test("round-trips with withBasePath", () => {
    for (const path of ["/", "/new-session", "/server/a/session/b?q=1#h"])
      expect(stripBasePath(withBasePath(path, "/openrho"), "/openrho")).toBe(path)
  })
})
