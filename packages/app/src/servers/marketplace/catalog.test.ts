import { describe, expect, test } from "bun:test"
import { bestValue, catalogOffers, type ServerOffer } from "./catalog"

const row = (id: string, priceMonthly: number, memoryGb: number, vcpu = 1) =>
  ({
    id,
    provider: "p",
    model: id,
    city: "c",
    country: "c",
    countryCode: "CC",
    arch: "x86",
    vcpu,
    memoryGb,
    storageGb: 20,
    transfer: { allowanceTb: 1 },
    priceMonthly,
    inStock: true,
    orderable: true,
  }) satisfies ServerOffer

const catalog = (configs: ServerOffer[]) => ({ live: true, configs, sources: { p: "ok" }, ordering: { p: true } })

describe("servers", () => {
  test("a server too small to run OpenRho is not listed anywhere", () => {
    expect(catalogOffers(catalog([row("tiny", 8.99, 1), row("two", 8.99, 2)])).map((item) => item.id)).toEqual(["two"])
  })

  test("best value first: one row per memory size, each dearer one with more memory", () => {
    const rows = [
      row("two-dear", 14.99, 2),
      row("four", 12.99, 4, 2),
      row("two", 8.99, 2),
      row("four-arm", 13.99, 4, 2),
      row("eight", 23.99, 8, 4),
      row("six-dearer-than-eight", 52.99, 6),
      row("four-more-cores", 12.99, 4, 3),
    ]

    expect(bestValue(rows).map((item) => item.id)).toEqual(["two", "four-more-cores", "eight"])
  })

  test("a sold out or unorderable server is not offered", () => {
    expect(
      bestValue([{ ...row("gone", 8.99, 2), inStock: false }, row("four", 12.99, 4)]).map((item) => item.id),
    ).toEqual(["four"])
  })
})
