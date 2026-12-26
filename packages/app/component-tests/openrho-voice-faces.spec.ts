import { expect, test } from "../../lab/playwright/test"

// Every voice of ours wears its face where it is chosen; a voice without one is only its name.
test("the voices of ours wear their faces, the others only their names", async ({ mount, page }) => {
  await mount("app-settings-voice-speaks--faces")
  const face = (key: string) => page.locator(`[data-voice="${key}"] img.or-voice-face`)

  for (const key of ["local:alba", "premium:june", "premium:rhett", "standard:michael", "standard:fantine"]) {
    await expect(face(key)).toBeVisible()
    await expect.poll(() => face(key).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(192)
  }

  await expect(page.locator('[data-voice="local:marius"]')).toBeVisible()
  await expect(face("local:marius")).toHaveCount(0)
  await page.screenshot({ path: "component-tests/test-results/voice-faces.png", fullPage: true })
})
