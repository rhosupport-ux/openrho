import { describe, expect, test } from "bun:test"
import { makeRings } from "../../src/terminals/rings"

const bytes = (text: string) => new TextEncoder().encode(text)
const rings = (...parts: string[]) => {
  const listen = makeRings()
  return parts.map((part) => listen(bytes(part)))
}

describe("what counts as a program calling the person", () => {
  test("a bell does", () => expect(rings("done\x07")).toEqual([true]))
  test("plain output does not", () => expect(rings("bell, beep, needs you? [y/N]\r\n")).toEqual([false]))
  test("the bell that ends a title is not one", () =>
    expect(rings("\x1b]0;claude\x07", "\x1b]2;x\x07")).toEqual([false, false]))
  test("a title cut in two is still a title", () =>
    expect(rings("\x1b]0;cla", "ude\x07", "\x07")).toEqual([false, false, true]))
  test("an escape cut from its bracket", () => expect(rings("\x1b", "]0;t\x07")).toEqual([false, false]))
  test("a title ended by ESC backslash", () => expect(rings("\x1b]0;t\x1b\\", "\x07")).toEqual([false, true]))
  test("notices do: OSC 9, 777 and 99", () =>
    expect(rings("\x1b]9;Claude needs you\x07", "\x1b]777;notify;Claude;waits\x07", "\x1b]99;i=1;hello\x1b\\")).toEqual(
      [true, true, true],
    ))
  test("a progress bar (OSC 9;4) is not a notice", () => expect(rings("\x1b]9;4;1;40\x07")).toEqual([false]))
  test("a folder report (OSC 9;9) is not a notice", () => expect(rings("\x1b]9;9;/home\x07")).toEqual([false]))
  test("a bell inside a device string is swallowed", () =>
    expect(rings("\x1bPq\x07\x1b\\", "\x07")).toEqual([false, true]))
  test("a string that is broken off does not swallow the next bell", () =>
    expect(rings("\x1b]0;half\x18", "\x07")).toEqual([false, true]))
  test("letters of more bytes that hold 0x9d or 0x90 open nothing", () => expect(rings("”М\x07")).toEqual([true]))
  test("a long picture costs no memory and hides nothing after it", () =>
    expect(rings("\x1b]1337;File=" + "A".repeat(200_000), "\x07", "\x07")).toEqual([false, false, true]))
})
