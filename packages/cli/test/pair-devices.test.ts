import { expect, test } from "bun:test"
import { findPaired, formatPaired } from "../src/commands/handlers/pair/common"

const at = Date.UTC(2026, 11, 23, 12)
const device = (id: string, name: string, used?: number) => ({
  id,
  name,
  time: { paired: at, ...(used ? { used } : {}) },
})
const paired = {
  devices: [device("a1", "Pixel 9", at), device("b2", "iPhone"), device("c3", "iPhone")],
  older: {},
}

test("lists every device with the ID that removes it", () => {
  const lines = formatPaired(paired).split("\n")
  expect(lines.map((line) => line.split(/\s+/).at(-1))).toEqual(["a1", "b2", "c3", "older"])
  expect(lines[0]).toMatch(/^Pixel 9 +paired Dec 23, 2026.* +last used Dec 23, 2026/)
  expect(lines[1]).toContain("not used yet")
  expect(formatPaired({ devices: [] })).toBe("No device is paired.")
})

test("finds a device by ID or by a name only it has", () => {
  expect(findPaired(paired, "pixel 9")).toMatchObject({ id: "a1" })
  expect(findPaired(paired, "c3")).toMatchObject({ id: "c3" })
  expect(findPaired(paired, "older")).toMatchObject({ id: "older" })
  expect(String(findPaired(paired, "iPhone"))).toContain("2 devices are called iPhone")
  expect(String(findPaired({ devices: [] }, "older"))).toContain("No paired device is called older")
})
