import { expect, test } from "bun:test"
import { openrho } from "./call"

const inside = { argv: ["/opt/OpenRho/openrho", "--orb"], execPath: "/opt/OpenRho/openrho", env: {} }

test("the orb calls through the OpenRho it was started from", () => {
  expect(openrho(inside)).toBe("/opt/OpenRho/openrho")
  // An AppImage's program lies in a folder that goes with it: the file the person has is started instead.
  expect(openrho({ ...inside, env: { APPIMAGE: "/home/p/OpenRho.AppImage" } })).toBe("/home/p/OpenRho.AppImage")
})

test("an orb on its own has no OpenRho to call through unless one is named", () => {
  expect(openrho({ argv: ["electron", "."], execPath: "electron", env: {} })).toBeUndefined()
  expect(openrho({ argv: ["electron", "."], execPath: "electron", env: { ORB_APP: "/usr/bin/openrho" } })).toBe(
    "/usr/bin/openrho",
  )
})
