import { expect, test, type Locator, type Page } from "@playwright/test"
import { draftHref } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

// The Marketplace has the magic board behind it, day and night.
test.use({ serviceWorkers: "block", actionTimeout: 30_000 })

const panel = (page: Page) => page.locator('[data-component="openrho-panel"]')
const tab = (page: Page, name: string) => panel(page).locator(".or-tabs").getByText(name, { exact: true })

async function openMarketplace(page: Page) {
  const directory = "C:/OpenRho/Board"

  await mockWorkspace(page, {
    name: "Board",
    directory,
    project: { name: "Board" },
    sessions: [],
    seed: { tabs: [{ type: "draft", draftID: "draft_board", server: "local", directory }] },
  })
  await page.route("**/api/experimental/addon*", (route) => route.fulfill({ json: { unreachable: false, items: [] } }))
  await page.route(/\/api\/experimental\/(machine-memory|chat-connectors|memory-disk|rhobear)/, (route) =>
    route.fulfill({ status: 404, json: {} }),
  )
  await page.goto(draftHref("draft_board"))
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: "Marketplace" }).click()
  await expect(panel(page).locator(".or-market-head h2")).toBeVisible({ timeout: APP_READY_TIMEOUT })
}

/**
 * Every word that lies on the board itself, with nothing solid between, is read at AA: its ink against the worst pixel
 * behind it. The words are made clear for the picture, one picture for each screenful.
 */
async function readable(page: Page, where: string) {
  const body = panel(page).locator(".or-body")
  const count = await body.evaluate((root) => {
    const bare = [...root.querySelectorAll<HTMLElement>("*")].filter((element) => {
      if (![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
        return false
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
      for (let at: HTMLElement | null = element; at && at !== root; at = at.parentElement) {
        const paint = getComputedStyle(at)
        if (/^rgb\(/.test(paint.backgroundColor) || paint.backgroundImage !== "none") return false
      }

      return true
    })
    bare.forEach((element, index) => {
      element.dataset.bare = String(index)
      element.dataset.ink = getComputedStyle(element).color
    })

    return bare.length
  })
  expect(count, `${where}: words on the board`).toBeGreaterThan(0)

  const worst = new Map<string, { said: string; ratio: number }>()
  const tall = await body.evaluate((root) => ({ all: root.scrollHeight, one: root.clientHeight }))
  for (let top = 0; top < tall.all; top += Math.floor(tall.one * 0.8)) {
    await body.evaluate((root, y) => root.scrollTo(0, y), top)
    // The words that are wholly in sight now, each by its own box: a paragraph is far wider than what is written in it.
    const boxes = await body.evaluate((root) => {
      const seen = root.getBoundingClientRect()

      return [...root.querySelectorAll<HTMLElement>("[data-bare]")].flatMap((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const box = range.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        if (box.top < seen.top || box.bottom > seen.bottom || !hit || !element.contains(hit)) return []

        return [
          {
            id: element.dataset.bare!,
            ink: element.dataset.ink!,
            said: element.textContent!.slice(0, 50),
            x: box.x,
            y: box.y,
            width: Math.min(box.right, seen.right) - box.x,
            height: box.height,
          },
        ]
      })
    })
    const clear = await page.addStyleTag({
      content: "[data-bare] { color: transparent !important; transition: none !important }",
    })
    const ground = await page.screenshot()
    await clear.evaluate((element) => (element as Element).remove())
    const ratios = await page.evaluate(
      async ([png, list]) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext("2d")!
        context.drawImage(image, 0, 0)
        const light = (r: number, g: number, b: number) => {
          const [x, y, z] = [r, g, b]
            .map((part) => part / 255)
            .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))

          return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!
        }

        return list.map((words) => {
          // A mixed color is written in shares of one, color(srgb r g b), and not in 255ths.
          const scale = words.ink.startsWith("color(srgb ") ? 255 : 1
          const [r, g, b] = words.ink
            .replace("color(srgb ", "")
            .match(/[\d.]+/g)!
            .map((part) => Number(part) * scale)
          const front = light(r!, g!, b!)
          const data = context.getImageData(words.x, words.y, words.width, words.height).data
          let low = Infinity
          for (let at = 0; at < data.length; at += 4) {
            const back = light(data[at]!, data[at + 1]!, data[at + 2]!)
            low = Math.min(low, (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05))
          }

          return { id: words.id, said: words.said, ratio: low }
        })
      },
      [ground.toString("base64"), boxes] as const,
    )
    for (const one of ratios) worst.set(one.id, one)
  }
  await body.evaluate((root) => {
    root.scrollTo(0, 0)
    for (const element of root.querySelectorAll("[data-bare]")) element.removeAttribute("data-bare")
  })
  for (const one of worst.values())
    expect.soft(one.ratio, `${where}: "${one.said}" against its ground`).toBeGreaterThanOrEqual(4.5)
}

for (const scheme of ["light", "dark"] as const) {
  for (const width of [1440, 1000]) {
    test(`the magic board stands behind the Marketplace, ${scheme} ${width}`, async ({ page }, info) => {
      test.setTimeout(400_000)
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" })
      await openMarketplace(page)

      // One board behind the whole page, and it does not scroll away with it.
      const board = panel(page).locator("canvas")
      await expect(board).toHaveCount(1)
      // A canvas the compositor takes for solid is left undrawn in a strip under the belt.
      await expect(board).toHaveCSS("opacity", "0.999")
      const whole = (await panel(page).boundingBox())!
      expect(await board.boundingBox()).toEqual(whole)
      await panel(page).locator(".or-market-note").last().scrollIntoViewIfNeeded()
      expect(await board.boundingBox()).toEqual(whole)

      const card = panel(page).locator(".or-market-front-card").first()
      expect(await card.evaluate((element) => getComputedStyle(element).backgroundColor)).toMatch(/^rgb\(/)

      // Nothing of page colour is laid behind the words: the dots themselves make way for them.
      for (const words of await panel(page).locator(".or-market-head, .or-market-note").all()) {
        await expect(words).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
        await expect(words).toHaveCSS("box-shadow", "none")
      }

      await readable(page, "Everything")

      await panel(page).locator(".or-market-head").scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`board-${scheme}-${width}.png`) })

      // The same board stays behind the tabs, and it is gone when the Marketplace is left.
      await board.evaluate((element) => element.setAttribute("data-first", ""))
      // Add-ons and Plans open from their cards under Run my business.
      const pages = [
        ["Our apps"],
        ["Pictures"],
        ["3D"],
        ["Files"],
        ["Business"],
        ["Business", "Add-ons"],
        ["Business", "Lite"],
      ]
      for (const [top, card] of pages) {
        const where = card ?? top!
        await tab(page, top!).click()
        if (card)
          await panel(page)
            .locator(".or-body")
            .getByRole("button", { name: new RegExp(`\\b${card}\\b`) })
            .first()
            .click()
        await expect(panel(page).locator("canvas[data-first]")).toHaveCount(1)
        await expect(board).toHaveCount(1)
        await readable(page, where)
        await panel(page)
          .locator(".or-body")
          .evaluate((element) => element.scrollTo(0, 0))
        await page.screenshot({ path: info.outputPath(`board-${scheme}-${width}-${where.replace(/ /g, "-")}.png`) })
      }
      // A thing's own page, opened from a card, keeps the board and is read on it too.
      await tab(page, "Voice").click()
      await panel(page).locator("button.or-ours").first().click()
      await expect(panel(page).getByText("Back to Voice")).toBeVisible()
      await expect(board).toHaveCount(1)
      await readable(page, "a thing's page")
      await panel(page)
        .locator(".or-body")
        .evaluate((element) => element.scrollTo(0, 0))
      await page.screenshot({ path: info.outputPath(`board-${scheme}-${width}-thing.png`) })

      // A page of tables stays plain.
      await tab(page, "Business").click()
      await panel(page)
        .locator(".or-body")
        .getByRole("button", { name: /^Servers/ })
        .first()
        .click()
      await expect(panel(page).locator("canvas")).toHaveCount(0)

      await page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: "New chat" }).first().click()
      // The new chat has a picture of its own; the board does not come along.
      await expect(page.locator("canvas[data-first]")).toHaveCount(0)
    })
  }
}
