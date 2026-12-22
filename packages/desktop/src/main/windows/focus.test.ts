import { expect, test } from "bun:test"
import { raiseWindow } from "./focus"

function recorded(top = false) {
  const calls: string[] = []

  return {
    calls,
    app: { focus: () => void calls.push("app.focus") },
    win: {
      isMinimized: () => true,
      restore: () => void calls.push("restore"),
      focus: () => void calls.push("focus"),
      isAlwaysOnTop: () => top,
      setAlwaysOnTop: (on: boolean) => void calls.push(`top:${on}`),
    },
  }
}

test("on Windows a window comes in front of another program by being on top for a moment", () => {
  const { calls, win, app } = recorded()
  raiseWindow(win, app, "win32")
  expect(calls).toEqual(["top:true", "restore", "focus", "top:false"])
})

test("a window the person keeps on top stays there, and other systems need no lift", () => {
  const kept = recorded(true)
  raiseWindow(kept.win, kept.app, "win32")
  expect(kept.calls).toEqual(["restore", "focus"])
  const linux = recorded()
  raiseWindow(linux.win, linux.app, "linux")
  expect(linux.calls).toEqual(["restore", "focus"])
})
