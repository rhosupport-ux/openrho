import { expect, test } from "bun:test"
import { dict } from "../../runtime/i18n/en"
import { OUR_APPS, OUR_PRODUCTS } from "../brand/apps"
import { SIGNS } from "../brand/product-marks"

/** Signs with no card under Our apps, and why. */
const elsewhere = new Map([
  ["imagine", "a tool inside OpenRho: Make pictures, and Tools"],
  ["vision", "a tool inside OpenRho: Make pictures, and Tools"],
  ["voice", "a tool inside OpenRho: Talk and listen, and Tools"],
  ["search", "a tool inside OpenRho: Search the web, and Tools"],
  ["servers", "Servers, in the Marketplace"],
  ["openrho", "this app"],
  ["healthrho", "not out"],
  ["reachrho", "not out"],
  ["vault", "not out"],
])

test("every product in the marks file has a card under Our apps, or is named here with a reason", () => {
  const carded = new Set<string>(OUR_APPS.map((app) => app.sign))

  expect(Object.keys(SIGNS).filter((sign) => !carded.has(sign) && !elsewhere.has(sign))).toEqual([])
  expect([...elsewhere.keys()].filter((sign) => carded.has(sign) || !(sign in SIGNS))).toEqual([])
})

test("Our apps are the six, each with its page on our site and words the dictionary has", () => {
  expect(OUR_APPS.map((app) => app.name)).toEqual(["ShapeRho", "GoRho", "DriveRho", "DeskRho", "DemoRho", "Reviews"])

  for (const product of OUR_PRODUCTS) {
    expect(new URL(product.page).hostname).toBe("rhobear.ai")
    expect(dict[product.line]).toBeString()

    if ("belt" in product) expect(dict[product.belt]).toBeString()
  }
})

test("what a person types for an app finds its card", () => {
  const reached = (word: string) =>
    OUR_PRODUCTS.filter((product) => `${product.name} ${product.find.join(" ")}`.toLowerCase().includes(word)).map(
      (product) => product.name,
    )

  expect(reached("3d")).toEqual(["ShapeRho"])
  expect(reached("forge")).toEqual(["ShapeRho"])
  expect(reached("game")).toEqual(["GoRho"])
  expect(reached("phone")).toEqual(["DeskRho"])
  expect(reached("capturd")).toEqual(["DemoRho"])
})
