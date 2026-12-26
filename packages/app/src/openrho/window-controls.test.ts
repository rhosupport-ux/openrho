import { expect, test } from "bun:test"
import type { Platform } from "@/runtime/platform/platform"
import { windowControls } from "./window-controls"

// SAFETY: windowControls reads only the kind of platform, its system and its zoom.
const desktop = (os: "windows" | "linux" | "macos") => ({ platform: "desktop", os }) as Platform

test("Linux, whose own bar is hidden too, keeps room for its buttons on the side they are on", () => {
  const linux = windowControls(desktop("linux"))

  expect(linux["--openrho-window-controls"]).toBe(windowControls(desktop("windows"))["--openrho-window-controls"])
  expect(linux["--openrho-window-controls"]).toContain("titlebar-area-width")
  expect(linux["--openrho-mac-controls"]).toBe("env(titlebar-area-x, 0px)")
})

test("macOS keeps room on the left only, and a browser none", () => {
  expect(windowControls(desktop("macos"))).toEqual({
    "--openrho-window-controls": undefined,
    "--openrho-mac-controls": "84px",
  })
  // SAFETY: see above.
  expect(windowControls({ platform: "web" } as Platform)).toEqual({})
})
