import { describe, expect, test } from "bun:test"
import { homeStart, startFolder } from "./home-start"

const base = { frame: true, all: false, ready: true, desktop: true, loading: false }

describe("homeStart", () => {
  test("the app always starts on the new chat", () => {
    expect(homeStart({ ...base, project: "/work" })).toEqual({ show: "chat", directory: "/work" })
  })

  test("a browser with no folder yet starts in the machine's own folder", () => {
    expect(homeStart({ ...base, desktop: false, fallback: "/srv" })).toEqual({ show: "chat", directory: "/srv" })
  })

  test("the desktop app leaves its first folder to the first launch", () => {
    expect(homeStart({ ...base, fallback: "/home/me" })).toEqual({ show: "home" })
  })

  test("nothing opens before the open chats and folders are known", () => {
    expect(homeStart({ ...base, ready: false, project: "/work" })).toEqual({ show: "wait" })
    expect(homeStart({ ...base, loading: true })).toEqual({ show: "wait" })
  })

  test("asking for all chats, and a phone-width window, still show them", () => {
    expect(homeStart({ ...base, all: true, project: "/work" })).toEqual({ show: "home" })
    expect(homeStart({ ...base, frame: false, project: "/work" })).toEqual({ show: "home" })
  })

  test("Chat always starts on its new chat, in the folder the server runs in", () => {
    expect(homeStart({ ...base, side: "chat", fallback: "/home/me", project: "/work" })).toEqual({
      show: "chat",
      directory: "/home/me",
    })
    // A newcomer has no project of their own, and still gets the new chat.
    expect(homeStart({ ...base, side: "chat", fallback: "/home/me" })).toEqual({ show: "chat", directory: "/home/me" })
  })

  test("Chat waits for the folder while the server still says nothing", () => {
    expect(homeStart({ ...base, side: "chat", loading: true })).toEqual({ show: "wait" })
    expect(homeStart({ ...base, side: "chat" })).toEqual({ show: "home" })
  })
})

describe("startFolder", () => {
  const list = () => [{ worktree: "/a" }, { worktree: "/b" }, { worktree: "/c" }]
  const used = () => [{ worktree: "/c" }]

  test("the picked folder, else the last used, else another used one", () => {
    expect(startFolder({ list, used, last: () => ({ worktree: "/b" }) }, "/a")).toBe("/a")
    expect(startFolder({ list, used, last: () => ({ worktree: "/b" }) }, "/gone")).toBe("/b")
    expect(startFolder({ list, used, last: () => undefined }, undefined)).toBe("/c")
  })

  test("a folder nobody used, such as the engine's settings, is never the start", () => {
    expect(startFolder({ list, used: () => [], last: () => undefined }, undefined)).toBeUndefined()
  })
})
