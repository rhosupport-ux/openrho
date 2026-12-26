import { expect, test } from "bun:test"
import type { OrbLook } from "./shared"
import { createLook } from "./look"

const look = (phase: OrbLook["phase"], label = phase) => ({ phase, label, level: 0 })

test("the window that is talked to owns the orb until it is quiet", () => {
  const shown: OrbLook["phase"][] = []
  const orb = createLook<string>((next) => shown.push(next.phase))
  orb.talk("a")
  orb.from("a", look("listening"))
  // Another window reads something aloud meanwhile.
  orb.from("b", look("speaking"))
  orb.from("a", look("thinking"))
  orb.from("b", look("idle"))
  orb.from("a", look("idle"))
  expect(shown).toEqual(["listening", "thinking", "idle"])
  orb.from("b", look("speaking"))
  orb.from("a", look("thinking"))
  expect(shown.at(-1)).toBe("speaking")
})

test("a press moves the orb to that window, and a closed window lets go of it", () => {
  const shown: OrbLook["phase"][] = []
  const orb = createLook<string>((next) => shown.push(next.phase))
  orb.from("a", look("speaking"))
  orb.talk("b")
  orb.from("a", look("speaking"))
  orb.from("b", look("listening"))
  orb.closed("a")
  expect(shown).toEqual(["speaking", "listening"])
  orb.closed("b")
  expect(shown.at(-1)).toBe("idle")
  orb.from("a", look("thinking"))
  expect(shown.at(-1)).toBe("thinking")
})
