import { describe, expect, test } from "bun:test"
import { MARKET_PANELS } from "./panel-model"
import { findPlaces, PLACES, placesOn } from "./places"

const names = (list: readonly { id: string }[]) => list.map((place) => place.id)

describe("the places", () => {
  test("the Marketplace stands first, on both sides", () => {
    expect(names(placesOn("code"))[0]).toBe("front")
    expect(names(placesOn("chat"))[0]).toBe("front")
  })

  test("Code has them all; Chat keeps what a person who builds nothing still uses", () => {
    expect(placesOn("code")).toHaveLength(PLACES.length)
    expect(names(placesOn("chat")).toSorted()).toEqual([
      "automations",
      "front",
      "memory",
      "questions",
      "skills",
      "tools",
    ])
  })

  test("each place is there once, and each has a sign", () => {
    expect(new Set(names(PLACES)).size).toBe(PLACES.length)
    expect(PLACES.filter((place) => !("sign" in place) && place.id !== "terminals")).toEqual([])
  })

  // A new panel that is in no list could be opened by nobody.
  test("every panel the app has is a place, a room of the Marketplace, or has a way in of its own", async () => {
    const model = await Bun.file(new URL("panel-model.ts", import.meta.url)).text()

    const panels = [
      ...model
        .split("export type Panel =")[1]!
        .split("| MarketPanel")[0]!
        .matchAll(/\| "([\w-]+)"/g),
    ]
    // For you has its row while something waits, the credit its line at the foot of the side bar.

    const own = ["for-you", "credit"]

    expect(panels.length).toBeGreaterThan(5)
    expect(panels.filter((match) => !own.includes(match[1]!) && !names(PLACES).includes(match[1]!))).toEqual([])
    expect(MARKET_PANELS.some((id) => id === "front")).toBe(true)
  })

  test("a search finds a place by any part of its name, whatever the case", () => {
    const list = [{ name: "Pull requests" }, { name: "API keys" }, { name: "Memory" }]

    expect(findPlaces(list, " KEY ")).toEqual([{ name: "API keys" }])
    expect(findPlaces(list, "")).toEqual(list)
    expect(findPlaces(list, "zzz")).toEqual([])
  })
})
