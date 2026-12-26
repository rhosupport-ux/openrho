import { expect, test } from "bun:test"
import { hasSound } from "../src/audio"

const open = () => true

const none = () => false

const missing = () => {
  throw new Error("ENOENT")
}

test("a server with no sound card and no sound server has no sound, so the engine never starts there", () => {
  expect(hasSound({}, none, missing)).toBe(false)
  expect(hasSound({ XDG_RUNTIME_DIR: "/run/user/1000" }, none, () => ["controlC0", "seq", "timer"])).toBe(false)
})

test("a card, a sound server beside the person's session, a named one and Windows' own all count", () => {
  expect(hasSound({}, none, () => ["controlC0", "pcmC0D0p"], open)).toBe(true)
  expect(
    hasSound({ XDG_RUNTIME_DIR: "/run/user/1000" }, (file) => file === "/run/user/1000/pulse/native", missing),
  ).toBe(true)
  expect(hasSound({ PULSE_SERVER: "tcp:desk" }, none, missing)).toBe(true)
  expect(hasSound({}, (file) => file === "/mnt/wslg/PulseServer", missing)).toBe(true)
})

test("a sound card this person may not open is no sound: its name stands there, and the engine floods the screen", () => {
  const card = () => ["controlC0", "pcmC0D0c", "pcmC0D0p"]
  const locked = () => false
  expect(hasSound({}, none, card, locked)).toBe(false)
  expect(hasSound({}, none, card, locked, "record")).toBe(false)
  // A sound server speaks to the card for them.
  expect(hasSound({ PULSE_SERVER: "tcp:desk" }, none, card, locked)).toBe(true)
})

test("playing asks for a card that plays, recording for one that records", () => {
  const speaker = () => ["controlC0", "pcmC0D3p"]
  const microphone = () => ["controlC1", "pcmC1D0c"]
  expect(hasSound({}, none, speaker, open, "play")).toBe(true)
  expect(hasSound({}, none, speaker, open, "record")).toBe(false)
  expect(hasSound({}, none, microphone, open, "play")).toBe(false)
  expect(hasSound({}, none, microphone, open, "record")).toBe(true)
  // The one it may open can be the second.
  expect(
    hasSound(
      {},
      none,
      () => ["pcmC0D0p", "pcmC1D0p"],
      (file) => file === "/dev/snd/pcmC1D0p",
    ),
  ).toBe(true)
})
