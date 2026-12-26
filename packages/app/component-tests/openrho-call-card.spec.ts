import { expect, test } from "../../lab/playwright/test"

// The orb is the card: big, centred, one word under it, what was last said, and three signs.
test("the call card is the orb, one word, the sentence and three signs", async ({ mount, page }) => {
  await mount("app-voice-call--card")
  const card = page.locator('[data-component="openrho-talk"]')
  const buttons = page.locator(".or-talk-bar button")

  await expect(buttons).toHaveCount(3)

  for (const [index, name] of ["Mute", "End", "Voice settings"].entries()) {
    await expect(buttons.nth(index)).toHaveAccessibleName(name)
    await expect(buttons.nth(index)).toHaveAttribute("title", name)
    await expect(buttons.nth(index)).toHaveText("")
  }

  await expect(card).not.toContainText("talking to")
  await expect(card).not.toContainText("charges")
  const box = (await card.boundingBox())!
  const orb = (await card.locator(".or-talk-orb").boundingBox())!
  // What is seen, not the box round it: the rows of the canvas that hold ink.

  const seen = await card.locator(".or-talk-orb canvas").evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data

    const rows = Array.from({ length: canvas.height }, (_, row) => row).filter((row) =>
      Array.from({ length: canvas.width }, (_, column) => column).some(
        (column) => pixels[(row * canvas.width + column) * 4 + 3] > 0,
      ),
    )

    return ((rows.at(-1)! - rows[0] + 1) * canvas.getBoundingClientRect().height) / canvas.height
  })

  expect(seen / box.height).toBeGreaterThanOrEqual(1 / 3)
  await expect(card.locator(".or-talk-said")).toHaveText("Shall I fix it?")
  expect(Math.abs(orb.x + orb.width / 2 - (box.x + box.width / 2))).toBeLessThan(2)
  await page.screenshot({ path: "component-tests/test-results/call-card.png" })
})

// A voice model saved while a call runs says so at its row, with the one way to use it at once.
test("the voice model just saved during a call says to restart it", async ({ mount, page }) => {
  await mount("app-voice-call--restart")
  const flag = page.getByRole("status").filter({ hasText: "Saved. Restart the call to use it." })

  await expect(flag).toHaveCount(1)
  await expect(flag.getByRole("button", { name: "Restart call" })).toBeVisible()
  await page.screenshot({ path: "component-tests/test-results/call-restart.png", fullPage: true })
})

// He sees a window only after it is pressed, says which at the orb, and stops in one press.
test("the talk asks about the window in front, and stops in one press", async ({ mount, page }) => {
  await mount("app-voice-call--look")
  const ask = page.getByRole("dialog", { name: "May I look?" })

  // Pressed the moment it is there: nothing is chosen by a hand that was already on its way down. First, so that
  // nothing slow stands between the question and the press.
  await expect(ask).toBeFocused()
  await ask.getByRole("button", { name: "This window" }).click()
  await expect(ask).toBeVisible()
  await expect(ask.getByRole("img", { name: "Roof quote" })).toBeVisible()
  await expect(ask.getByRole("button", { name: "Invoice 14" })).toHaveCount(0)
  // No coloured ring round the question: End is the only colour.
  await expect(ask).toHaveCSS("outline-style", "none")
  await page.screenshot({ path: "component-tests/test-results/call-look-ask.png" })
  await page.waitForTimeout(800)
  // In a talk Space means holding to talk: it never presses a card's button.
  await ask.getByRole("button", { name: "This window" }).press("Space")
  await expect(ask).toBeVisible()
  await ask.getByRole("button", { name: "This window" }).click()
  const looking = page.locator('[data-component="openrho-talk"]').getByRole("button", { name: /Looking at Roof quote/ })

  await expect(looking).toBeVisible()
  await page.screenshot({ path: "component-tests/test-results/call-look-on.png" })
  await looking.click()
  await expect(looking).toHaveCount(0)
})

test("another window is picked only after asking for the list", async ({ mount, page }) => {
  await mount("app-voice-call--look")
  const ask = page.getByRole("dialog", { name: "May I look?" })

  await expect(ask).toBeFocused()
  await page.waitForTimeout(800)
  await ask.getByRole("button", { name: "Another window" }).click()
  await ask.getByRole("button", { name: "Invoice 14" }).click()
  await expect(page.getByRole("button", { name: /Looking at Invoice 14/ })).toBeVisible()
})

test("Escape answers no", async ({ mount, page }) => {
  await mount("app-voice-call--look")
  const ask = page.getByRole("dialog", { name: "May I look?" })

  await expect(ask).toBeFocused()
  await page.waitForTimeout(800)
  await page.keyboard.press("Escape")
  await expect(ask).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Looking at/ })).toHaveCount(0)
})

test("a Mac that does not allow it says why, with the way to the setting", async ({ mount, page }) => {
  await mount("app-voice-call--look-blocked")
  const notice = page.getByRole("dialog", { name: "I cannot see your windows yet" })

  await expect(notice).toContainText("allow Screen Recording for OpenRho")
  await expect(notice.getByRole("button", { name: "Open System Settings" })).toBeVisible()
  await page.screenshot({ path: "component-tests/test-results/call-look-blocked.png" })
})

// Ours, in ink; red while muted. The only other colour on the card is End.
test("the orb is ink, and red when muted", async ({ mount, page }) => {
  const colours = () =>
    page.locator(".or-talk-orb canvas").evaluate((canvas) => {
      const style = getComputedStyle(canvas)
      const probe = canvas.ownerDocument.createElement("span")
      canvas.closest(".or-talk")!.append(probe)

      const of = (name: string) => {
        probe.style.color = `var(${name})`

        return getComputedStyle(probe).color
      }

      const found = { dots: style.color, balls: style.outlineColor, ink: of("--rb-ink"), red: of("--rb-red") }
      probe.remove()

      return found
    })

  await mount("app-voice-call--card")
  const spoken = await colours()
  expect([spoken.dots, spoken.balls]).toEqual([spoken.ink, spoken.ink])

  await mount("app-voice-call--muted")
  await expect(page.locator(".or-talk-word")).toHaveText("Muted")
  const muted = await colours()
  expect([muted.dots, muted.balls]).toEqual([muted.red, muted.red])
  await page.screenshot({ path: "component-tests/test-results/call-card-muted.png" })

  // Muted while it talks, it says Speaking and is still red.
  await mount("app-voice-call--muted-while-it-speaks")
  await expect(page.locator(".or-talk-word")).toHaveText("Speaking")
  const talking = await colours()
  expect([talking.dots, talking.balls]).toEqual([talking.red, talking.red])
})

// A pink button does not say "this ends it": End and the muted red are the day's red at night too.
test("at night End and the muted orb keep the day's red", async ({ mount, page }) => {
  const reds = async (theme: string) => {
    await mount("app-voice-call--card", { globals: { theme } })
    const card = page.locator('[data-component="openrho-talk"]')

    const end = await page
      .getByRole("button", { name: "End" })
      .locator("span")
      .evaluate((span) => {
        const style = getComputedStyle(span)

        return [style.backgroundColor, style.color]
      })

    const ground = await card.evaluate((node) => getComputedStyle(node).backgroundColor)

    await mount("app-voice-call--muted", { globals: { theme } })
    await expect(page.locator(".or-talk-word")).toHaveText("Muted")
    const orb = await page.locator(".or-talk-orb canvas").evaluate((canvas) => getComputedStyle(canvas).color)

    return { ground, red: [...end, orb] }
  }

  const day = await reds("light")
  const night = await reds("dark")

  // It really is night, or the next line proves nothing.
  expect(night.ground).not.toBe(day.ground)
  expect(night.red).toEqual(day.red)
  await page.screenshot({ path: "component-tests/test-results/call-card-muted-night.png" })
})
