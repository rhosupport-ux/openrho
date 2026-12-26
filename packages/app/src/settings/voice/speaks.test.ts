import { expect, test } from "bun:test"
import type { VoiceSettingsState } from "@/runtime/platform/voice"
import { voiceName } from "./speaks"

const state: VoiceSettingsState = {
  status: { state: "idle" },
  output: "rhobear",
  voice: "alba",
  hosted: { model: "rhobear-tts-premium", voice: "clone:c1" },
  credit: "",
  voices: [{ id: "alba", label: "Alba", credit: "free" }],
  hostedReady: true,
  hostedKeySaved: false,
  signedIn: true,
  providers: [],
}

const t = Object.assign((key: string) => (key === "openrho.voice.yours.chosen" ? "Saved voice" : key), {
  count: (key: string) => key,
})

test("a saved voice is named by neither its internal id nor as the person's own: it may be somebody else's", () => {
  expect(voiceName(state, t)).toBe("Saved voice")
})
