import { expect, test } from "bun:test"
import type { ConfigEntry } from "@openrho/client/promise"
import { pointNow, points, sumUpAt, sumUpSettings, type SumUpModel } from "./sum-up"

const model = (context: number, tier?: number): SumUpModel => ({
  id: "big",
  provider: { id: "shop" },
  limit: { context },
  cost: tier ? { tiers: [{ tier: { size: tier } }] } : {},
})
const doc = (compaction: object) => ({ type: "document", info: { compaction } }) as unknown as ConfigEntry

test("without a choice the real point is shown, not a hidden one", () => {
  expect(sumUpAt(model(1_000_000), {})).toBe(960_000)
  expect(points(model(1_000_000), {})[0]).toEqual({ at: undefined, shown: 960_000 })
  expect(sumUpAt(model(0), {})).toBeUndefined()
})

test("a choice holds for its own model, and the last file wins", () => {
  const settings = sumUpSettings([
    doc({ at: { "shop/big": 100_000, "shop/other": 50_000 } }),
    doc({ at: { "shop/big": 250_000 } }),
  ])
  expect(sumUpAt(model(1_000_000), settings)).toBe(250_000)
  expect(pointNow(model(1_000_000), settings)).toEqual({ at: 250_000, shown: 250_000 })
  expect(sumUpAt({ ...model(1_000_000), id: "third" }, settings)).toBe(960_000)
})

test("only points the model holds, the last one as late as it can", () => {
  const list = points(model(200_000), {})
  expect(list.map((point) => point.shown)).toEqual([170_000, 50_000, 100_000, 150_000, 184_000])
  expect(pointNow(model(200_000), { at: { "shop/big": 750_000 } })).toEqual({ at: 200_000, shown: 184_000 })
})

test("where a long chat starts to cost more is marked", () => {
  expect(points(model(1_050_000, 272_000), {}).find((point) => point.pricier)).toEqual({
    at: 272_000,
    shown: 272_000,
    pricier: true,
  })
})

test("a number written into the file by hand is a choice too", () => {
  const settings = { at: { "shop/big": 333_000 } }
  expect(pointNow(model(1_000_000), settings)).toEqual({ at: 333_000, shown: 333_000 })
  // Under the lowest the engine takes, it shows as what the engine does.
  expect(pointNow(model(1_000_000), { at: { "shop/big": 5_000 } })).toEqual({ at: 50_000, shown: 50_000 })
})
