import { expect, test } from "bun:test"
import { entries } from "./menu"

const none = () => {}
const base = { atLogin: false, settings: none, startAtLogin: none, stopLooking: none, quit: none }
const labels = (platform: NodeJS.Platform) => entries({ ...base, platform }).map((entry) => entry.label)

test("the orb's menu: settings, start with the computer where that exists, stop looking, quit", () => {
  expect(labels("win32")).toEqual([
    "Settings",
    "Notifications",
    "Start with Windows",
    "Stop looking at my screen",
    "Quit Rho",
  ])
  expect(labels("darwin")).toContain("Start when I sign in")
  expect(labels("linux")).toEqual(["Settings", "Notifications", "Stop looking at my screen", "Quit Rho"])
})

test("start with Windows shows what is set and flips it; settings waits for the engine", () => {
  const set: boolean[] = []
  const [settings, , start] = entries({
    ...base,
    platform: "win32",
    atLogin: true,
    settings: undefined,
    startAtLogin: (on) => set.push(on),
  })
  expect(settings!.enabled).toBe(false)
  expect(start!.checked).toBe(true)
  start!.click!()
  expect(set).toEqual([false])
})

test("inside OpenRho he opens all of it, and the tray hides him and brings him back", () => {
  const did: string[] = []
  const full = (hidden: boolean) =>
    entries({
      ...base,
      platform: "win32",
      openEverything: () => did.push("open"),
      seen: { hidden, flip: () => did.push("flip") },
    })
  expect(full(false).map((entry) => entry.label)).toEqual([
    "Open everything",
    "Settings",
    "Notifications",
    "Start with Windows",
    "Hide Rho",
    "Stop looking at my screen",
    "Quit Rho",
  ])
  const hidden = full(true)
  expect(hidden.map((entry) => entry.label)).toContain("Show Rho")
  hidden[0]!.click!()
  hidden.find((entry) => entry.label === "Show Rho")!.click!()
  expect(did).toEqual(["open", "flip"])
})

test("Call Rho is first where there is an OpenRho to take the call, and absent where there is none", () => {
  const called: true[] = []
  const [first] = entries({ ...base, platform: "linux", call: () => called.push(true) })
  expect(first!.label).toBe("Call Rho")
  first!.click!()
  expect(called).toHaveLength(1)
  expect(labels("linux")).not.toContain("Call Rho")
})
