import { expect, test } from "bun:test"
import { celebrate } from "./moment"

test("what connected is said once, a dialog does not hide it, and it goes by itself", async () => {
  document.hasFocus = () => true
  // happy-dom draws nothing: an animation that is over at once.
  Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation

  celebrate({ kind: "provider", title: "OpenAI connected", proof: "14 models ready" })
  const shown = () => document.querySelector(".or-celebrate")
  expect(shown()!.hasAttribute("data-live-announcer")).toBe(true)
  await Bun.sleep(1_000)
  expect(shown()!.querySelector("[role=status]")!.textContent).toBe("OpenAI connected. 14 models ready")
  expect(shown()!.querySelector("[data-state]")!.getAttribute("data-state")).toBe("done")
  await Bun.sleep(1_900)
  expect(shown()).toBeNull()
})
