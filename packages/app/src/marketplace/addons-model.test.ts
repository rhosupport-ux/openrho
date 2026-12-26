import { describe, expect, test } from "bun:test"
import { cards, type Addon, type DeskState } from "./addons-model"

const addon = (over: Partial<Addon> = {}): Addon => ({
  name: "rho-orb",
  title: "Rho orb",
  line: "A small orb.",
  price: "Free",
  version: "1.0.0",
  size: 2_400_000,
  on: false,
  update: false,
  ...over,
})

describe("add-on cards", () => {
  test("one main button for where the package stands", () => {
    const [get] = cards([addon()])
    expect(get).toMatchObject({ main: "get", removable: false, status: "Free · 2.4 MB" })
    expect(cards([addon({ installed: "1.0.0", on: true })])[0]).toMatchObject({
      main: "off",
      removable: true,
      status: "On",
    })
    expect(cards([addon({ installed: "1.0.0" })])[0]).toMatchObject({ main: "on", status: "Off" })
    expect(cards([addon({ installed: "1.0.0", on: true, update: true, version: "1.1.0" })])[0]).toMatchObject({
      main: "update",
      status: "On · 1.1.0 is ready",
    })
  })

  test("a small package is sized in KB, not as nothing", () => {
    expect(cards([addon({ size: 4_200 })])[0].status).toBe("Free · 4 KB")
    expect(cards([addon({ size: 120 })])[0].status).toBe("Free · 1 KB")
  })

  test("a package that cannot be got here yet stands there as coming soon, with nothing to press", () => {
    expect(named(cards([addon({ price: "$29" })]), "rho-orb")).toMatchObject({ main: "soon", removable: false })
    expect(named(cards([addon({ price: "$29", installed: "1.0.0" })]), "rho-orb")).toMatchObject({ main: "on" })
  })

  test("ShapeRho and DeskRho are seen though our list has no package for them", () => {
    const list = [addon(), addon({ name: "driverho", title: "DriveRho" })]
    expect(cards(list).map((card) => card.name)).toEqual(["rho-orb", "driverho", "deskrho", "shaperho"])
    // Its editor is in the program (Shape it): not "coming soon", and nothing to press here.
    expect(named(cards(list), "shaperho")).toMatchObject({ title: "ShapeRho", main: "none", removable: false })
    expect(named(cards(list), "deskrho")).toMatchObject({ title: "DeskRho", main: "buy", status: "From $29 a month" })
  })

  test("the day the list has them, the list's own entry stands and nothing is doubled", () => {
    const listed = cards([addon({ name: "shaperho", title: "ShapeRho" })]).filter((card) => card.name === "shaperho")
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ main: "get" })
  })

  test("DeskRho without its package never offers a Get that would fail", () => {
    const live: DeskState = { state: "on", number: "+14805550100", agents: false }

    expect(named(cards([], live), "deskrho")).toMatchObject({
      main: "none",
      removable: false,
      status: "Your number: +14805550100. Your chat reaches it through the RHOBEAR connector.",
    })
    // What opens in the browser needs no package.
    expect(named(cards([], { ...live, state: "pick_number" }), "deskrho")).toMatchObject({ main: "pick" })
    expect(named(cards([], "unknown"), "deskrho")).toMatchObject({ main: "check" })
  })
})

const named = (list: ReturnType<typeof cards>, name: string) => list.find((card) => card.name === name)

describe("DeskRho's card", () => {
  const desk = (over: Partial<Addon> = {}) => addon({ name: "deskrho", price: "From $29 a month", ...over })

  const at = (state: DeskState["state"], over: Partial<DeskState> = {}): DeskState => ({
    state,
    number: null,
    agents: false,
    ...over,
  })

  test("not bought, it says Buy at its price, and also before the account has answered as signed out", () => {
    expect(cards([desk()], at("buy"))[0]).toMatchObject({ main: "buy", status: "From $29 a month", removable: false })
    expect(cards([desk()], null)[0]).toMatchObject({ main: "buy" })
  })

  test("bought, the buyer picks a number or waits for set-up", () => {
    expect(cards([desk()], at("pick_number"))[0]).toMatchObject({
      main: "pick",
      status: "Bought. Pick your business number.",
    })
    expect(cards([desk()], at("getting_ready"))[0]).toMatchObject({ main: "check", status: "Setting up your number…" })
    expect(cards([desk()], at("off"))[0]).toMatchObject({
      main: "open",
      status: "Your plan ended or the line is paused.",
    })
  })

  test("with a number it is got, then turned on and off by the account's own switch", () => {
    const live = (agents: boolean) => at("on", { number: "+14805550100", agents })
    expect(cards([desk()], live(false))[0]).toMatchObject({
      main: "get",
      status: "Your number: +14805550100. Your chat reaches it through the RHOBEAR connector.",
    })
    expect(cards([desk({ installed: "1.0.0", on: true })], live(true))[0]).toMatchObject({
      main: "off",
      status: "On · +14805550100",
      removable: true,
    })
    // Switched off on another computer: this one offers to turn it on again.
    expect(cards([desk({ installed: "1.0.0", on: true })], live(false))[0]).toMatchObject({
      main: "on",
      status: "Off · +14805550100",
    })
  })

  test("an account that cannot be read is said, with nothing to buy by mistake", () => {
    expect(cards([desk()], "unknown")[0]).toMatchObject({ main: "check", status: "DeskRho did not answer." })
  })
})
