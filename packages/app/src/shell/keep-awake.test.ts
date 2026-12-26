import { expect, test } from "bun:test"
import { onThisComputer, statusKeepsComputerAwake, workKeepsComputerAwake } from "./keep-awake-decision"

test("only a chat that is working keeps the computer awake", () => {
  expect(statusKeepsComputerAwake("running")).toBe(true)

  for (const status of ["input", "failed", "unread", "idle"] as const)
    expect(statusKeepsComputerAwake(status)).toBe(false)
})

test("a working chat or a running automation keeps the computer awake", () => {
  expect(workKeepsComputerAwake({ chats: ["idle", "unread"], automationsRunning: 0 })).toBe(false)
  expect(workKeepsComputerAwake({ chats: ["idle", "running"], automationsRunning: 0 })).toBe(true)
  expect(workKeepsComputerAwake({ chats: ["input", "failed"], automationsRunning: 1 })).toBe(true)
  expect(workKeepsComputerAwake({ chats: [], automationsRunning: 0 })).toBe(false)
})

test("an agent on another machine does not keep this computer awake", () => {
  expect([...onThisComputer([{ key: "local", here: true }, { key: "box", here: false }])]).toEqual(["local"])
})
