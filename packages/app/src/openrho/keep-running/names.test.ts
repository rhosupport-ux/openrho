import { beforeEach, expect, test } from "bun:test"
import { rentedName, setRentedNames } from "./names"

beforeEach(() => setRentedNames({}))

test("a rented server goes by the name in the account, and never by its number", () => {
  const key = "computers:9fb3d3e1"
  const number = "rhobear-own-space-520d1ce2"
  expect(rentedName(key, number, "Always-on server")).toBe("Always-on server")
  setRentedNames({ [key]: "Shop server" })
  expect(rentedName(key, number, "Always-on server")).toBe("Shop server")
  expect(rentedName("computers:other", "Kitchen PC", "Always-on server")).toBe("Kitchen PC")
  expect(JSON.parse(localStorage.getItem("openrho.keep.names")!)).toEqual({ [key]: "Shop server" })
})
