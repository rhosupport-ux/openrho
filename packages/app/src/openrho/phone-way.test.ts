import { expect, test } from "bun:test"
import { phoneWay, type Remote } from "./panel-model"

const remote = (change: Partial<Remote> = {}): Remote => ({
  enabled: true,
  removed: false,
  machine: { id: "m1", name: "Studio PC" },
  online: true,
  ...change,
})

test("Pair a Phone follows the RHOBEAR account", () => {
  expect(phoneWay(undefined, false)).toBe("loading")
  expect(phoneWay(undefined, true)).toBe("failed")
  expect(phoneWay(null, false)).toBe("signed-out")
  expect(phoneWay(remote({ enabled: false }), false)).toBe("ask")
  // On, and our server does not know this computer yet, or does not see it.
  expect(phoneWay(remote({ machine: null, online: null }), false)).toBe("connecting")
  expect(phoneWay(remote({ online: false }), false)).toBe("connecting")
  expect(phoneWay(remote(), false)).toBe("ready")
})
