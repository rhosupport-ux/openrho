import { describe, expect, test } from "bun:test"
import { consoleReturnWindow, LINK_SCHEMES, READ_SCHEMES } from "./deep-links"
import { oldLinkScheme } from "./legacy-name"

describe("Console return deep links", () => {
  test("reads the originating Desktop window", () => {
    expect(consoleReturnWindow("openrho://console/authorized?window=window-a")).toBe("window-a")
    expect(consoleReturnWindow("openrho://console/authorized?window=window%20b")).toBe("window b")
  })

  test("rejects unrelated and malformed links", () => {
    expect(consoleReturnWindow("openrho://console/other?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("openrho://other/authorized?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("https://console/authorized?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("not a url")).toBeUndefined()
    expect(consoleReturnWindow("openrho://console/authorized")).toBeUndefined()
  })
})

test("only our own link name is claimed; the old one is still read", () => {
  expect(LINK_SCHEMES).toEqual(["openrho"])
  expect(READ_SCHEMES).toEqual(["openrho", oldLinkScheme])
})
