import { expect, test } from "@playwright/test"
import type { OpenRhoEvent } from "@openrho/client/promise"
import { SERVER } from "../utils/app"
import { installSseTransport } from "../utils/sse-transport"
import { openSession } from "../utils/workspace"

const setup = async (page: import("@playwright/test").Page, name: string) => {
  const replies: string[] = [],
    guard: string[] = []
  const transport = await installSseTransport(page, { server: SERVER })
  page.on("request", (r) => {
    if (r.method() !== "GET" && /guard/.test(r.url()))
      guard.push(`${r.method()} ${new URL(r.url()).pathname} ${r.postData()}`)
  })
  const workspace = await openSession(page, {
    name,
    onPermissionReply: (r) => void replies.push(`${r.permissionID} ${JSON.stringify(r.body)}`),
  })
  await transport.waitForConnection()
  await workspace.editor.click()
  const ask = (id: string, metadata: unknown) =>
    transport.send({
      id: `evt_${id}`,
      created: 1700000001000,
      location: { directory: workspace.directory },
      type: "permission.asked",
      data: { id, sessionID: workspace.session.id, action: "shell", resources: ["rm -rf ../old-photos"], metadata },
    } as OpenRhoEvent)
  const active = () =>
    page.evaluate(() => {
      const a = document.activeElement
      return a ? `${a.tagName} ${a.getAttribute("data-answer") ?? a.getAttribute("aria-label") ?? ""}` : "none"
    })
  return {
    replies,
    guard,
    ask,
    active,
    type: async (text: string) => {
      for (const key of text) {
        await page.keyboard.press(key === " " ? "Space" : key, { delay: 20 })
        await page.waitForTimeout(70)
      }
    },
  }
}

test("a live server's switch is not turned by typing on", async ({ page }) => {
  const s = await setup(page, "Typed server")
  await s.type("please ")
  void s.ask("per_server", {
    required: true,
    guard: {
      mode: "big",
      always: ["server"],
      folder: "/p",
      asked: Date.now(),
      findings: [
        {
          kind: "server",
          say: "server.change",
          title: "change a server",
          target: "shop.example",
          undo: "no",
          key: "server:shop.example",
          allows: "work on shop.example",
          always: ["server"],
          level: "change",
          live: true,
        },
      ],
    },
  })
  await s.type("make the header blue and the footer")
  await page.waitForTimeout(500)
  console.log(
    `SEEN server: replies=${JSON.stringify(s.replies)} guard=${JSON.stringify(s.guard)} active=${await s.active()}`,
  )
  expect(s.guard).toEqual([])
  expect(s.replies).toEqual([])
})

for (const held of [false, true])
  test(`Enter for one card never answers the next: ${held ? "held" : "pressed twice"}`, async ({ page }) => {
    const s = await setup(page, "Two cards")
    void s.ask("per_one", {})
    await page.locator('[data-component="openrho-guard"]').waitFor()
    await page.waitForTimeout(2500)
    for (let n = 0; n < 8 && !(await s.active()).startsWith("BUTTON 1"); n++) await page.keyboard.press("Tab")
    await page.waitForTimeout(200)
    const first = await s.active()
    void s.ask("per_two", {})
    await page.waitForTimeout(100)
    if (held) {
      for (let n = 0; n < 60; n++) {
        await page.keyboard.down("Enter")
        await page.waitForTimeout(40)
      }
      await page.keyboard.up("Enter")
    } else
      for (let n = 0; n < 6; n++) {
        await page.keyboard.press("Enter")
        await page.waitForTimeout(110)
      }
    await page.waitForTimeout(500)
    console.log(
      `SEEN ${held ? "held" : "twice"}: afterOne=${first} replies=${JSON.stringify(s.replies)} active=${await s.active()}`,
    )
    expect(s.replies.filter((r) => r.startsWith("per_two"))).toEqual([])
  })
