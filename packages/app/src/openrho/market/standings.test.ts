import { describe, expect, test } from "bun:test"
import facts from "./model-facts.json"
import file from "./model-standings.json"
import { longSession, sessionPrice, standingIn, TURNS, type Standings } from "./standings"

const standings: Standings = file

const rows = Object.entries(standings.models)

describe("what the world uses and pays", () => {
  test("the numbers belong to models we know, with dates and only lengths the page has words for", () => {
    const days = [standings.from, standings.to, standings.usedAsOf, standings.paidAsOf]
    const lengths = new Set<string>(TURNS)
    const cells = rows.flatMap(([, row]) => row.spend)

    expect(rows.length).toBeGreaterThan(0)
    expect(rows.map(([id]) => id).filter((id) => !(id in facts))).toEqual([])
    expect(days.filter((day) => !/^20\d\d-\d\d-\d\d$/.test(day))).toEqual([])
    expect(cells.filter((cell) => !lengths.has(cell.turns) || cell.usd <= 0)).toEqual([])
  })

  test("a better place never has less use", () => {
    const ranked = rows.flatMap(([, row]) => (row.rank && row.share ? [{ rank: row.rank, share: row.share }] : []))
    const shares = ranked.toSorted((a, b) => a.rank - b.rank).map((row) => row.share)

    expect(shares.length).toBeGreaterThan(1)
    expect(shares).toEqual(shares.toSorted((a, b) => b - a))
  })

  test("a longer session is said as a range, as one price, or not at all", () => {
    const cell = (app: string, usd: number, turns = "10-49-turns") => ({ app, turns, usd })

    expect(longSession({ spend: [cell("a", 0.0193), cell("b", 0.361)] })).toEqual({ low: "$0.019", high: "$0.36" })
    expect(longSession({ spend: [cell("a", 0.0193), cell("b", 0.0194)] })).toEqual({ low: "$0.019", high: undefined })
    expect(longSession({ spend: [cell("a", 0.0999), cell("b", 0.1)] })).toEqual({ low: "$0.100", high: undefined })
    expect(longSession({ spend: [cell("a", 0.0999), cell("b", 0.104)] })).toEqual({ low: "$0.100", high: undefined })
    expect(longSession({ spend: [cell("a", 0.002, "1-turn")] })).toBeUndefined()
    expect(longSession(undefined)).toBeUndefined()
    expect(sessionPrice(0.00043)).toBe("< $0.001")
  })

  test("a model id that names a key of Object.prototype has no standing", () => {
    expect(
      ["constructor", "__proto__", "toString"].filter((id) => standingIn(standings.models, id) !== undefined),
    ).toEqual([])
  })
})
