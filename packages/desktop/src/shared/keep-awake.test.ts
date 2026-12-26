import { expect, test } from "bun:test"
import { selectKeepAwakeBlocker } from "./ipc-contract"

test("holds the computer awake only while the setting is on and something is working", () => {
  expect(selectKeepAwakeBlocker({ enabled: true, working: true })).toBe("prevent-app-suspension")
  expect(selectKeepAwakeBlocker({ enabled: true, working: false })).toBeUndefined()
  expect(selectKeepAwakeBlocker({ enabled: false, working: true })).toBeUndefined()
  expect(selectKeepAwakeBlocker({ enabled: false, working: false })).toBeUndefined()
})
