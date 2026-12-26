import { expect, test } from "@playwright/test"
import type { OpenRhoEvent } from "@openrho/client/promise"
import { SERVER } from "../utils/app"
import { installSseTransport } from "../utils/sse-transport"
import { openSession } from "../utils/workspace"

// Nobody presses an answer: the person goes on typing their sentence while the card comes up.
for (const [name, rest, hold] of [
  ["words with spaces", "blue and make the header much wider please ", 0],
  ["a number", "and make 2 pictures of it please", 0],
  ["a suggestion taken with Tab", "@pho\t and the footer", 0],
  ["Enter at the end", "blue and wider please", 1],
  ["Enter held down", "", 2],
] as const)
  test(`typing on over a delete card answers nothing: ${name}`, async ({ page }) => {
    const replies: unknown[] = []
    const transport = await installSseTransport(page, { server: SERVER })
    const workspace = await openSession(page, {
      name: "Typed over",
      onPermissionReply: (reply) => void replies.push(reply.body),
    })
    await transport.waitForConnection()
    await workspace.editor.click()
    await page.keyboard.type("please use the big ", { delay: 50 })
    if (hold === 2) await page.keyboard.down("Enter")
    void transport.send({
      id: "evt_typed_1",
      created: 1700000001000,
      location: { directory: workspace.directory },
      type: "permission.asked",
      data: {
        id: "per_typed_1",
        sessionID: workspace.session.id,
        action: "shell",
        resources: ["rm -rf ../old-photos"],
        metadata: {},
      },
    } as OpenRhoEvent)
    const focus: string[] = []
    const look = async (key: string) => {
      const now = await page.evaluate(() => {
        const a = document.activeElement
        return a
          ? `${a.tagName} ${a.getAttribute("data-answer") ?? a.getAttribute("data-component") ?? ""} ${(a.textContent ?? "").slice(0, 24)}`
          : "none"
      })
      if (focus.at(-1)?.split(" :: ")[1] !== now) focus.push(`${key} :: ${now}`)
    }
    if (hold === 2)
      for (let n = 0; n < 40; n++) {
        await page.keyboard.down("Enter")
        await page.waitForTimeout(50)
        await look("held")
      }
    for (const key of rest) {
      await page.keyboard.press(key === " " ? "Space" : key === "\t" ? "Tab" : key, { delay: 20 })
      await page.waitForTimeout(70)
      await look(key)
    }
    if (hold) await page.keyboard.press("Enter")
    await page.waitForTimeout(600)
    await look("end")
    const card = page.locator('[data-component="openrho-guard"]')
    console.log(
      `SEEN ${name}: replies=${JSON.stringify(replies)} card=${await card.count()} view=${await card.getAttribute("data-view").catch(() => "gone")} focus=${JSON.stringify(focus)}`,
    )
    expect(replies).toEqual([])
    await expect(card).toBeVisible()
  })
