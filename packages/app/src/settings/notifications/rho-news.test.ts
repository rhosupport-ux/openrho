import { expect, test } from "bun:test"
import { rhoNews } from "./rho-news"

test("Rho counts as on from the version that tells news", () => {
  expect(rhoNews({ on: true, installed: "1.0.0", version: "1.1.0" })).toEqual({ offered: true, on: false })
  expect(rhoNews({ on: true, installed: "1.1.0", version: "1.1.0" })).toEqual({ offered: true, on: true })
  expect(rhoNews({ on: true, installed: "1.1.0", version: "1.10.0" })).toEqual({ offered: true, on: true })
  expect(rhoNews({ on: false, installed: "1.10.0", version: "1.10.0" })).toEqual({ offered: true, on: false })
})

test("while only a version without news is to be had, there is no switch that promises it", () => {
  expect(rhoNews({ on: false, version: "1.0.0" }).offered).toBe(false)
  expect(rhoNews({ on: true, installed: "1.0.0", version: "1.0.0" }).offered).toBe(false)
  expect(rhoNews({ on: false, version: "1.1.0" }).offered).toBe(true)
  expect(rhoNews({ on: true, installed: "1.1.0", version: "1.0.0" })).toEqual({ offered: true, on: true })
})
