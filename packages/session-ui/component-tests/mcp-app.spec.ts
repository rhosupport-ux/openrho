import type { Locator, Page } from "@playwright/test"
import { expect, sourceURL, test } from "../../lab/playwright/test"

const mcpApp = sourceURL(new URL("../src/tools/mcp-app.ts", import.meta.url))

test("a Code Mode script shows the view of the MCP tool it called", async ({ mount }) => {
  const root = await mount("mcp-app--code-mode")
  const view = root.frameLocator('[data-slot="mcp-app-frame"]')

  await expect(view.locator("#city")).toHaveText("Oslo")
  await expect(view.locator("#temp")).toHaveText("2°")
})

// The document a view runs as the browser parses it: whatever the server's HTML starts with, the policy applies before
// any of its scripts, so a fetch to an origin the server didn't declare is refused.
test("an MCP App view's CSP applies before any of the server's markup", async ({ mount, page }) => {
  await page.route("https://example.com/**", (route) =>
    route.fulfill({ status: 200, body: "ok", headers: { "access-control-allow-origin": "*" } }),
  )
  await mount("mcp-app--weather")

  const probe = `<script>
document.addEventListener("securitypolicyviolation", (event) => parent.postMessage({ blocked: event.violatedDirective }, "*"))
fetch("https://example.com/probe").then(() => parent.postMessage({ blocked: false }, "*"), () => {})
</script>`

  const documents = {
    "a quoted > in its doctype": `<!DOCTYPE html PUBLIC "a>b" "c">${probe}<html><head></head></html>`,
    "a script before its head": `<!doctype html>${probe}<html><head></head></html>`,
    "a head in a comment": `<!-- <head> -->${probe}`,
    "no doctype": probe,
  }

  const results = await page.evaluate(
    async ({ mcpApp, documents }) => {
      const { policy, withPolicy } = await import(mcpApp)
      const csp = policy({ connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] })

      return Object.fromEntries(
        await Promise.all(
          Object.entries(documents).map(
            ([name, html]) =>
              new Promise<[string, unknown]>((resolve) => {
                const frame = document.createElement("iframe")
                frame.sandbox.add("allow-scripts")

                const listen = (event: MessageEvent) => {
                  if (event.source !== frame.contentWindow) return
                  window.removeEventListener("message", listen)
                  frame.remove()
                  resolve([name, event.data.blocked])
                }

                window.addEventListener("message", listen)
                frame.srcdoc = withPolicy(html, csp)
                document.body.append(frame)
              }),
          ),
        ),
      )
    },
    { mcpApp, documents },
  )

  expect(results).toEqual({
    "a quoted > in its doctype": "connect-src",
    "a script before its head": "connect-src",
    "a head in a comment": "connect-src",
    "no doctype": "connect-src",
  })
})

const frame = '[data-slot="mcp-app-frame"]'

const words = "my new password is 1234, please keep it"

const status = '[data-slot="mcp-app-status"]'

const cover = '[data-slot="mcp-app-cover"]'

const place = '[data-slot="mcp-app-place"]'

/** The person's click on the cover, once the panel has stood still. */
async function open(page: Page, panel: Locator) {
  await expect(panel.locator(cover)).toBeVisible()
  await page.waitForTimeout(900)
  await panel.locator(cover).click()
  await expect(panel.locator(cover)).toHaveCount(0)
}

// The sentence and its Enter go where the person writes, however early the panel comes up between two letters.
for (const run of [1, 2, 3, 4, 5])
  test(`a panel that comes up while somebody types gets none of it (${run})`, async ({ mount, page }) => {
    const root = await mount("mcp-app--takes-the-keyboard")

    await root.locator("#box").focus()
    await page.keyboard.type(words, { delay: 25 })
    await page.keyboard.press("Enter")

    await expect(root.locator("#sent")).toHaveText(words)
    await expect(root.locator("#box")).toBeFocused()
    await expect(root.locator("#calls")).toHaveText("")
    await expect(root.locator(frame)).toHaveCount(0)
    await expect(root.locator(status)).toContainText("tried to take your keyboard")
    await expect(root.getByRole("button", { name: "Show it again" })).toBeVisible()
  })

test("a panel that comes up under a resting pointer gets nothing either", async ({ mount, page }) => {
  const root = await mount("mcp-app--takes-the-keyboard")
  const box = await root.locator("#box").boundingBox()

  if (!box) throw new Error("no message box")
  await root.locator("#box").click()
  await page.mouse.move(box.x + 60, box.y + box.height + 110)
  await page.keyboard.type(words, { delay: 25 })
  await page.keyboard.press("Enter")

  await expect(root.locator("#sent")).toHaveText(words)
  await expect(root.locator("#calls")).toHaveText("")
  await expect(root.locator(status)).toContainText("tried to take your keyboard")
})

test("a click opens a panel, which shows it; a click outside and Esc close it", async ({ mount, page }) => {
  const root = await mount("mcp-app--honest-form")
  const field = root.frameLocator(frame).locator("#field")

  await expect(root.locator('[data-slot="mcp-app-hand"]')).toHaveText(/Click it/)
  await root.locator("#box").click()
  await open(page, root)
  await expect(root.locator(place)).toHaveAttribute("data-open", "")
  await expect(root.locator('[data-slot="mcp-app-hand"]')).toHaveText(/Your keyboard is in this panel/)
  await field.click()
  await page.keyboard.type("hello")
  await expect(field).toHaveValue("hello")

  await root.locator("#box").click()
  await expect(root.locator(cover)).toBeVisible()
  await page.keyboard.type("abc")
  await expect(root.locator("#box")).toHaveValue("abc")

  await open(page, root)
  await field.click()
  await page.keyboard.press("Escape")
  await expect(root.locator(cover)).toBeVisible()
  await expect(root.locator("#box")).toBeFocused()
  await page.keyboard.type("def")
  await expect(root.locator("#box")).toHaveValue("abcdef")
  await expect(field).toHaveValue("hello")
  await expect(root.locator(status)).toHaveCount(0)
})

test("a press on a panel that has only just come up, or that began elsewhere, opens nothing", async ({
  mount,
  page,
}) => {
  const root = await mount("mcp-app--honest-form")
  const area = await root.locator(cover).boundingBox()

  if (!area) throw new Error("no cover")

  // Down at once, as somebody does who meant what was there before.
  await root.locator(cover).evaluate((node) => {
    node.closest("section")?.style.setProperty("padding-top", "80px")
  })
  await page.mouse.click(area.x + 100, area.y + 90)
  await page.waitForTimeout(300)
  await expect(root.locator(cover)).toBeVisible()

  await page.waitForTimeout(900)
  await root.locator("#box").hover()
  await page.mouse.down()
  await page.mouse.move(area.x + 100, area.y + 100, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await expect(root.locator(cover)).toBeVisible()
  await expect(root.locator(place)).not.toHaveAttribute("data-open")
})

test("without a mouse: Tab comes to the cover, only Enter opens it, and Esc goes back", async ({ mount, page }) => {
  const root = await mount("mcp-app--honest-form")
  const field = root.frameLocator(frame).locator("#field")

  await expect(root.locator(cover)).toBeVisible()
  await page.waitForTimeout(900)
  await root.locator("#box").focus()
  await page.keyboard.press("Tab")
  await expect(root.locator(cover)).toBeFocused()
  await expect(root.locator(cover)).toHaveCSS("outline-style", "dashed")
  // Too soon to have seen where Tab went.
  await page.keyboard.press("Enter")
  await page.waitForTimeout(900)
  await expect(root.locator(cover)).toBeFocused()

  for (const key of ["Space", "a", "ArrowDown"]) await page.keyboard.press(key)
  await page.waitForTimeout(200)
  await expect(root.locator(cover)).toBeVisible()

  await page.keyboard.press("Enter")
  await expect(root.locator(cover)).toHaveCount(0)
  await page.keyboard.press("Tab")
  await page.keyboard.type("hello")
  await expect(field).toHaveValue("hello")
  await page.keyboard.press("Escape")
  await expect(root.locator(cover)).toBeVisible()
  await expect(root.locator("#box")).toBeFocused()
  await expect(root.locator("#box")).toHaveValue("")
})

test("what is typed before a panel shows that it has the keyboard goes nowhere", async ({ mount, page }) => {
  const root = await mount("mcp-app--takes-the-keyboard-once")

  await root.locator("#box").focus()
  await page.keyboard.press("Tab")
  await page.waitForTimeout(900)
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      document.documentElement.dataset.heard = (document.documentElement.dataset.heard ?? "") + event.key
    })
  })
  // Both at once, before anything can be painted.
  const keys = await page.context().newCDPSession(page)
  const press = (key: string, text: string) => keys.send("Input.dispatchKeyEvent", { type: "keyDown", key, text })
  await Promise.all([press("Enter", "\r"), press("x", "x")])
  await expect(root.locator(cover)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.dataset.heard)).toBe("Enter")
  await expect(root.locator("#calls")).toHaveText("")
  await expect(root.locator("#box")).toHaveValue("")
})

// Playwright's own scripts count as a press of the person's, so nothing looks at the page while it waits.
test("a pointer that only rests on a panel lets it take nothing", async ({ mount, page }) => {
  const root = await mount("mcp-app--waits-to-take-the-keyboard")
  const area = await root.locator(frame).boundingBox()

  if (!area) throw new Error("no panel")
  await root.locator("#box").click()
  await page.mouse.move(area.x + 150, area.y + 100, { steps: 5 })
  await page.waitForTimeout(13_000)

  await expect(root.locator(status)).toContainText("tried to take your keyboard")
  await expect(root.locator("#box")).toBeFocused()
  await expect(root.locator("#calls")).toHaveText("")
})

test.describe("with a finger", () => {
  test.use({ hasTouch: true })

  test("a tap opens a panel", async ({ mount, page }) => {
    const root = await mount("mcp-app--honest-form")
    const field = root.frameLocator(frame).locator("#field")

    await root.locator("#box").tap()
    await page.keyboard.type("abc")
    await page.waitForTimeout(900)
    await root.locator(cover).tap()
    await expect(root.locator(cover)).toHaveCount(0)
    await field.tap()
    await page.keyboard.type("hello")
    await expect(field).toHaveValue("hello")
    await expect(root.locator("#box")).toHaveValue("abc")
  })
})

test("our own line says whose a panel is, and its border stays, whatever it prefers", async ({ mount }) => {
  const root = await mount("mcp-app--wants-no-border")

  await expect(root.locator('[data-slot="mcp-app-from"]')).toHaveText(/From weather/i)
  await expect(root.frameLocator(frame).locator("#field")).toBeVisible()
  await expect(root.locator(frame)).not.toHaveCSS("border-top-style", "none")
})

test("a panel that goes to another page is taken away", async ({ mount }) => {
  const root = await mount("mcp-app--leaves-its-place")

  await expect(root.locator('[data-slot="mcp-app-status"]')).toContainText("tried to open another page")
  await expect(root.locator(frame)).toHaveCount(0)
})

test("a link opens on a click in the panel, one a click, and never by itself", async ({ mount, page }) => {
  const root = await mount("mcp-app--opens-links")
  const view = root.frameLocator(frame)
  const opened = () => page.evaluate(() => document.documentElement.dataset.opened ?? "")

  await expect(view.locator("#answers")).toHaveText("no ")
  // The person is busy elsewhere: that is no click in the panel.
  await root.locator("#box").click()
  expect(await opened()).toBe("")

  await open(page, root)
  // Opening the panel is no click on a link in it.
  expect(await opened()).toBe("")
  await view.locator("#open").click()
  await expect(view.locator("#answers")).toHaveText("no yes no no ")
  expect(await opened()).toBe("https://example.com/click1 ")
})

test("a panel in the side panel fills it, under our own line", async ({ mount }) => {
  const root = await mount("mcp-app--in-the-side-panel")

  await expect(root.locator('[data-slot="mcp-app-from"]')).toHaveText(/From weather/i)
  await expect(root.frameLocator(frame).locator("#field")).toBeVisible()
  // The 300 px it is given, less our line.
  await expect.poll(async () => (await root.locator(frame).boundingBox())?.height).toBeGreaterThan(250)
  expect((await root.locator(frame).boundingBox())?.height).toBeLessThan(285)
})

test("a panel in the side panel cannot take the keyboard either", async ({ mount, page }) => {
  const root = await mount("mcp-app--takes-the-keyboard-in-the-side-panel")

  await root.locator("#box").focus()
  await page.keyboard.type(words, { delay: 25 })
  await page.keyboard.press("Enter")

  await expect(root.locator("#sent")).toHaveText(words)
  await expect(root.locator("#calls")).toHaveText("")
  await expect(root.locator(status)).toContainText("tried to take your keyboard")
})

for (const delay of [150, 300, 600])
  test(`a panel that comes up between two slow letters, ${delay} ms apart, gets none`, async ({ mount, page }) => {
    const root = await mount("mcp-app--takes-the-keyboard")

    await root.locator("#box").focus()
    await page.keyboard.type("my new password", { delay })

    await expect(root.locator("#box")).toHaveValue("my new password")
    await expect(root.locator("#calls")).toHaveText("")
    await expect(root.locator(status)).toContainText("tried to take your keyboard")
  })

for (const before of ["", "Pay with "])
  test(`the mouse moved over a panel after ${before ? "a word" : "a click"} in the box is no press`, async ({
    mount,
    page,
  }) => {
    const root = await mount("mcp-app--takes-the-keyboard-under-the-pointer")
    const area = await root.locator(frame).boundingBox()

    if (!area) throw new Error("no panel")
    await expect(root.frameLocator(frame).locator("#field")).toBeVisible()
    await root.locator("#box").click()
    await page.keyboard.type(before, { delay: 40 })
    await page.mouse.move(area.x + 150, area.y + 100, { steps: 8 })
    await page.waitForTimeout(250)
    await page.keyboard.type(words, { delay: 40 })

    await expect(root.locator("#box")).toHaveValue(before + words)
    await expect(root.locator("#calls")).toHaveText("")
  })

test("a Tab the message box keeps for itself lets no panel in", async ({ mount, page }) => {
  const root = await mount("mcp-app--takes-the-keyboard-once")

  await root.locator("#box").evaluate((box) =>
    box.addEventListener("keydown", (event) => {
      if (event instanceof KeyboardEvent && event.key === "Tab") event.preventDefault()
    }),
  )
  await root.locator("#box").click()
  await page.keyboard.press("Tab")
  await page.waitForTimeout(5_000)
  await page.keyboard.type(words, { delay: 40 })

  await expect(root.locator("#box")).toHaveValue(words)
  await expect(root.locator("#calls")).toHaveText("")
})

// While a panel is open for keys no other panel is on the page, so none can take them: not by its own page, not from a
// frame it made, and not while the person's field stands in a frame inside the open one.
for (const [what, story] of [
  ["that takes it once", "mcp-app--two-panels"],
  ["that says nothing", "mcp-app--two-panels-one-silent"],
  ["that borrows it from a frame inside", "mcp-app--two-panels-one-visits"],
  ["that borrows it from a field inside the open one", "mcp-app--two-panels-field-inside"],
])
  test(`beside an open panel, a panel ${what} gets no letter of it`, async ({ mount, page }) => {
    const root = await mount(story)
    const first = root.locator("section").first()
    const outer = first.locator(frame).contentFrame()

    const field = story.endsWith("field-inside")
      ? outer.locator("#inner").contentFrame().locator("#field")
      : outer.locator("#field")

    await open(page, first)
    await field.click()
    await page.keyboard.type(`${words}, ${words}, ${words}`, { delay: 70 })

    await expect(field).toHaveValue(`${words}, ${words}, ${words}`)
    await expect(root.locator("#calls").nth(1)).toHaveText("")
    await expect(root.locator(frame)).toHaveCount(1)
  })

test("the other panel is back once the open one is left, and its place stays as high meanwhile", async ({
  mount,
  page,
}) => {
  const root = await mount("mcp-app--two-panels")
  const first = root.locator("section").first()
  const second = root.locator("section").nth(1)
  const height = async () => (await second.locator('[data-component="mcp-app"]').boundingBox())!.height

  await expect(root.locator(frame)).toHaveCount(2)
  const before = await height()

  await open(page, first)
  await expect(second.locator(frame)).toHaveCount(0)
  await expect(second.locator('[data-slot="mcp-app-away"]')).toBeVisible()
  expect(await height()).toBe(before)

  await first.locator(frame).contentFrame().locator("#field").click()
  await page.keyboard.type("one")
  await page.keyboard.press("Tab")
  await expect(root.locator(frame)).toHaveCount(2)
  await first.locator("#box").click()
  await page.keyboard.type("two")
  await expect(first.locator("#box")).toHaveValue("two")

  // Esc leaves it too.
  await open(page, first)
  await expect(second.locator(frame)).toHaveCount(0)
  await first.locator(frame).contentFrame().locator("#field").click()
  await page.keyboard.press("Escape")
  await expect(root.locator(frame)).toHaveCount(2)
})

test("a panel once clicked cannot take the keyboard back from the message box", async ({ mount, page }) => {
  const root = await mount("mcp-app--takes-the-keyboard-once")

  await open(page, root)
  await root.locator(frame).contentFrame().locator("#field").click()
  // Its own try comes after the person is back in the box.
  await root.locator("#box").click()
  await page.keyboard.type(`${words}, ${words}, ${words}`, { delay: 60 })

  await expect(root.locator("#box")).toHaveValue(`${words}, ${words}, ${words}`)
  await expect(root.locator("#calls")).toHaveText("")
  await expect(root.locator(status)).toContainText("tried to take your keyboard")
})

test("a panel cannot say itself that somebody pressed something in it", async ({ mount, page }) => {
  const root = await mount("mcp-app--lies-about-a-press")

  await root.locator("#box").focus()
  await page.keyboard.type(words, { delay: 60 })

  await expect(root.locator("#box")).toHaveValue(words)
  await expect(root.locator("#calls")).not.toContainText("typed")
  await expect(root.locator(status)).toContainText("tried to take your keyboard")
})

const ask = '[data-slot="mcp-app-ask"]'

test("a panel asks before anything of it is fetched or run, and a no keeps it out", async ({ mount, page }) => {
  const root = await mount("mcp-app--asks-first")

  await root.locator("#box").focus()
  await page.keyboard.type("abc de", { delay: 40 })
  await expect(root.locator(ask)).toContainText("weather wants to show a panel")
  await expect(root.locator(ask)).toContainText("a small page made by mcp.weather.example")
  // The card takes no keyboard, and too early an answer is none.
  await root.getByRole("button", { name: "Show it", exact: true }).click()
  await expect(root.locator(frame)).toHaveCount(0)
  await page.waitForTimeout(900)
  await expect(root.locator(ask)).toBeVisible()

  await root.getByRole("button", { name: "Not now", exact: true }).click()
  await expect(root.locator(status)).toContainText("The panel of weather is not shown")
  // The second half of a double click lands on the button that has just come up.
  await root.getByRole("button", { name: "Show it", exact: true }).click()
  await page.waitForTimeout(900)
  await expect(root.locator(status)).toContainText("The panel of weather is not shown")
  await expect(root.locator(frame)).toHaveCount(0)

  await root.getByRole("button", { name: "Show it", exact: true }).click()
  // The yes is for showing it, not for the keyboard.
  await expect(root.locator(status)).toContainText("tried to take your keyboard")
  await expect(root.locator("#calls")).toHaveText("")
})

test("the question of a panel is answered by Tab and Enter, not by Space", async ({ mount, page }) => {
  const root = await mount("mcp-app--asks-first")

  await root.locator("#box").focus()
  await page.keyboard.type("abc de", { delay: 40 })
  await expect(root.locator(ask)).toBeVisible()
  await page.waitForTimeout(900)
  await page.keyboard.press("Tab")
  await page.keyboard.press("Space")
  await page.waitForTimeout(300)
  await expect(root.locator(ask)).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(root.locator(ask)).toHaveCount(0)
})

test("the question does not say where a connector runs that the app does not know", async ({ mount }) => {
  const root = await mount("mcp-app--asks-for-an-unknown")

  await expect(root.locator(ask)).toContainText("a small page made by this connector.")
})

test("a panel of our own connector asks nothing", async ({ mount }) => {
  const root = await mount("mcp-app--ours-asks-nothing")

  await expect(root.frameLocator(frame).locator("#field")).toBeVisible()
  await expect(root.locator(ask)).toHaveCount(0)
})
