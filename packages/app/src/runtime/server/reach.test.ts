import { expect, test } from "bun:test"
import { reach } from "./reach"

const ALL = {
  terminal: true,
  changes: true,
  worktrees: true,
  shells: true,
  addons: true,
  makers: true,
  settings: true,
}

const NONE = {
  terminal: false,
  changes: false,
  worktrees: false,
  shells: false,
  addons: false,
  makers: false,
  settings: false,
}

test("the local computer can do all", () => {
  expect(reach("sidecar")).toEqual(ALL)
  expect(reach("http://127.0.0.1:4096")).toEqual(ALL)
})

test("a server a plugin connects to directly can do all", () => {
  expect(reach("ssh:studio")).toEqual(ALL)
  expect(reach("wsl:Ubuntu")).toEqual(ALL)
})

test("a computer opened through the account door can chat and nothing that lives on it", () => {
  expect(reach("computers:7f7c8f4a-0f6a-4f2e-9b3d-2d6c1b8a9e10")).toEqual(NONE)
})

test("an address that only contains the word is not the door", () => {
  expect(reach("http://computers:4096")).toEqual(ALL)
})
