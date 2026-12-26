import { expect, test } from "@playwright/test"
import { openSession } from "../utils/workspace"

// The orb is a little slower under the hand and settles when it is left.

test.use({ viewport: { width: 1440, height: 900 } })

const orb = ".or-empty canvas"

for (const motion of ["no-preference", "reduce"] as const) {
  test(`the empty chat's orb and the hand, motion: ${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await openSession(page, { name: "OrbHand" })
    const canvas = page.locator(orb)
    await expect(canvas).toBeVisible()
    const scale = () => canvas.evaluate((element) => Number(element.style.scale || 1))
    const box = (await canvas.boundingBox())!

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 60)

    if (motion === "reduce") {
      await page.waitForTimeout(600)
      expect(await scale()).toBe(1)
      return
    }

    await expect.poll(scale).toBe(1.06)
    await page.mouse.move(5, 5)
    await expect.poll(scale).toBe(1)
  })
}
