import { expect, test } from "bun:test"
import { goesTo } from "./goes-to"

test("a button that opens another company's page says which, before it is pressed", () => {
  expect(goesTo("Get Ollama", "https://ollama.com/download")).toBe("Get Ollama (ollama.com)")
  expect(goesTo("Manage usage", "https://www.chatgpt.com/settings/usage")).toBe("Manage usage (chatgpt.com)")
})

test("our own pages, and another program on this computer, are not named", () => {
  expect(goesTo("See DeskRho", "https://rhobear.ai/deskrho")).toBe("See DeskRho")
  expect(goesTo("See the plans", "https://api.rhobear.ai/buy")).toBe("See the plans")
  expect(goesTo("Install", "cursor://anysphere.cursor-deeplink/mcp/install")).toBe("Install")
  // Ours is ours only at the end of the name.
  expect(goesTo("See", "https://rhobear.ai.example.net/")).toBe("See (rhobear.ai.example.net)")
})
