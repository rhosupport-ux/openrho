import { expect, test } from "bun:test"
import { shareableWindows } from "./capture"

const thumbnail = { isEmpty: () => false, toPNG: () => new Uint8Array([1]), toJPEG: () => new Uint8Array([2]) }
const listed = (...names: string[]) => ({
  getSources: async () => names.map((name, at) => ({ id: `window:${at}:0`, name, thumbnail })),
})

test("the floating orb and its chat box are never the window a person looks at", async () => {
  // The orb floats above everything, so the system lists it first.
  const found = await shareableWindows(listed("Rho orb", "Rho chat", "Roof quote.txt - Mousepad", "Rho"), "granted")
  expect(found.windows.map((window) => window.name)).toEqual(["Roof quote.txt - Mousepad", "Rho"])
})
