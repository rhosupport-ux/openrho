import { expect, test } from "bun:test"
import { unreachedWords } from "./offline"

test("'No internet' is said only when the computer is offline", () => {
  expect(unreachedWords(new TypeError("Failed to fetch"), false)).toBe("openrho.market.noInternet")
  expect(unreachedWords(new TypeError("Failed to fetch"), true)).toBe("openrho.market.unreached")
  expect(unreachedWords(new DOMException("timed out", "TimeoutError"), true)).toBe("openrho.market.unreached")
  expect(unreachedWords(new Error("The price list answered HTTP 500"), true)).toBeUndefined()
})
