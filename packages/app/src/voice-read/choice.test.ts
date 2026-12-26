import { expect, test } from "bun:test"
import { preferredVoice } from "./choice"

test("person-owned choices outrank files and skills in the required order", () => {
  expect(preferredVoice({ chat: "chat", appAgent: "app", fileAgent: "file", skill: "skill" })).toBe("chat")
  expect(preferredVoice({ appAgent: "app", fileAgent: "file", skill: "skill" })).toBe("app")
  expect(preferredVoice({ fileAgent: "file", skill: "skill" })).toBe("file")
  expect(preferredVoice({ skill: "skill" })).toBe("skill")
  expect(preferredVoice({})).toBeUndefined()
})

test("an agent file cannot replace the choice the person made in the app", () => {
  expect(preferredVoice({ appAgent: "michael", fileAgent: "fantine" })).toBe("michael")
})
