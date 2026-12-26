import { expect, test } from "bun:test"
import { loginEntry, startsAtLogin } from "./orb-login"

const program = "C:\\Users\\a\\AppData\\Local\\Programs\\ai.rhobear.openrho\\OpenRho.exe"

test("inside OpenRho on Windows the orb starts with its own flag and name", () => {
  expect(loginEntry("win32", "ai.rhobear.openrho.orb", program)).toEqual({
    path: program,
    args: ["--orb"],
    name: "ai.rhobear.openrho.orb",
  })
  // On its own, and where the computer takes no name, the system's own entry is enough.
  expect(loginEntry("win32", undefined, program)).toEqual({})
  expect(loginEntry("linux", "ai.rhobear.openrho.orb", program)).toEqual({})
})

test("one program's two entries are read apart, by name", () => {
  // Windows counts every entry of a program file as its start-up, whatever it is started with.
  const settings = { openAtLogin: false, launchItems: [{ name: "ai.rhobear.openrho.orb", enabled: true }] }
  expect(startsAtLogin("win32", "ai.rhobear.openrho.orb", settings)).toBe(true)
  expect(startsAtLogin("win32", "ai.rhobear.openrho", settings)).toBe(false)
})

test("an entry switched off in Task Manager counts as off", () => {
  const settings = { openAtLogin: true, launchItems: [{ name: "orb", enabled: false }] }
  expect(startsAtLogin("win32", "orb", settings)).toBe(false)
  expect(startsAtLogin("darwin", "orb", settings)).toBe(true)
  expect(startsAtLogin("win32", undefined, settings)).toBe(true)
})
