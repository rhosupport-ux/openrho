import { expect, test } from "bun:test"
import { inFront } from "./in-front"

function calls(grant?: () => Promise<void>) {
  const list: string[] = []

  return {
    list,
    open: () => {
      list.push("open")

      return "opened"
    },
    grant: async () => {
      list.push("grant")
      await grant?.()
    },
  }
}

test("on Windows the right to come forward is passed on before the window opens", async () => {
  const seen = calls()
  expect(await inFront(seen.open, "win32", seen.grant)).toBe("opened")
  expect(seen.list).toEqual(["grant", "open"])
})

test("the window opens also when Windows refuses to pass it on", async () => {
  const seen = calls(() => Promise.reject(new Error("user32.dll")))
  expect(await inFront(seen.open, "win32", seen.grant)).toBe("opened")
  expect(seen.list).toEqual(["grant", "open"])
})

test.each<NodeJS.Platform>(["darwin", "linux"])("%s opens without it", async (platform) => {
  const seen = calls()
  expect(await inFront(seen.open, platform, seen.grant)).toBe("opened")
  expect(seen.list).toEqual(["open"])
})
