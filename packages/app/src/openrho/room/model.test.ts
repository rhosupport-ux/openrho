import { describe, expect, test } from "bun:test"
import { calls, complete, delivery, mentionAt, usedWords } from "./model"

const names = ["Builder", "Checker", "Chef"]

describe("the @ list while typing", () => {
  test("opens on an @ at the start or after a space, in the middle of a sentence too", () => {
    expect(mentionAt("@", 1, names)).toEqual({ from: 0, matches: ["Builder", "Checker", "Chef", "all"] })
    expect(mentionAt("ask @che", 8, names)).toEqual({ from: 4, matches: ["Checker", "Chef"] })
    expect(mentionAt("ask @che to look", 8, names)).toEqual({ from: 4, matches: ["Checker", "Chef"] })
  })

  test("an address is no name, and nothing matching closes it", () => {
    expect(mentionAt("write ann@che", 13, names)).toBeUndefined()
    expect(mentionAt("@zed", 4, names)).toBeUndefined()
    expect(mentionAt("hello", 5, names)).toBeUndefined()
  })

  test("choosing a name writes it with one space after it", () => {
    expect(complete("ask @ch", 7, 4, "Checker")).toEqual({ text: "ask @Checker ", caret: 13 })
    expect(complete("@b please", 2, 0, "Builder")).toEqual({ text: "@Builder please", caret: 9 })
  })

  test("says whom a message calls", () => {
    expect(calls("@checker look, and write ann@builder.example", names)).toEqual(["Checker"])
    expect(calls("@all go", names)).toEqual(names)
    expect(calls("hello", names)).toEqual([])
  })
})

describe("what the room has used", () => {
  test("tokens and money, and no dollars at all where no price is known", () => {
    expect(usedWords({ tokens: 148_200, cost: 0.321 }, "en-US")).toEqual({ tokens: "148K", cost: "$0.32" })
    expect(usedWords({ tokens: 950 }, "en-US")).toEqual({ tokens: "950" })
    expect(usedWords({ tokens: 10, cost: 0.0004 }, "en-US")).toEqual({ tokens: "10", cost: "<$0.01" })
  })
})

describe("how far a message came", () => {
  const members = [
    { id: "mbr_a", name: "Builder" },
    { id: "mbr_b", name: "Checker" },
  ]
  test("one word per step, with the names that got that far", () => {
    expect(delivery(undefined, members)).toEqual([])
    expect(delivery({ mbr_a: "seen", mbr_b: "sent" }, members)).toEqual([
      { state: "seen", names: ["Builder"] },
      { state: "sent", names: ["Checker"] },
    ])
    expect(delivery({ mbr_a: "failed", mbr_b: "failed", mbr_gone: "seen" }, members)).toEqual([
      { state: "failed", names: ["Builder", "Checker"] },
    ])
  })
})
