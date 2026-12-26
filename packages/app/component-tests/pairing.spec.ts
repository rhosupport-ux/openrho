import { expect, test } from "../../lab/playwright/test"

test("the connect screen can retry a failed health check after scanning a one-time QR code", async ({ mount }) => {
  const component = await mount("app-connect-to-server--retry-after-scan")
  await component.getByRole("button", { name: "Read fixture QR code" }).click()
  await expect(component.getByRole("alert")).toHaveText(
    "Could not connect. Check the server address and password, then try again.",
  )
  await expect(component.getByLabel("Pairing link", { exact: true })).toHaveValue(
    "https://build.example.test/auth/connect/example",
  )

  await component.getByRole("button", { name: "Connect", exact: true }).click()
  await expect(component.getByRole("status")).toHaveText("Connected to https://build.example.test in this preview.")
})

test("a Keep screen active read that fails offers Try again and keeps the switch enabled", async ({ mount, page }) => {
  // The page reads three more times, 1, 2 and 4 seconds apart, before it shows the failure.
  await page.clock.install()
  const component = await mount("plugins-pairing--screen-setting-fails")
  const toggle = component.getByRole("switch", { name: "Keep screen active", exact: true })
  const error = component.getByRole("alert").filter({ hasText: "Could not update the screen activity setting." })
  const retry = component.getByRole("button", { name: "Try again", exact: true })

  await expect(toggle).toBeDisabled()
  await page.clock.runFor(8_000)
  await expect(error).toBeVisible()
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()

  await retry.click()
  await expect(error).toHaveCount(0)
  await expect(retry).toHaveCount(0)
  await expect(toggle).toBeEnabled()

  await toggle.focus()
  await toggle.press("Space")
  await expect(toggle).toBeChecked()
  await expect(toggle).toBeEnabled()
})

test("Remove takes one device off the list and leaves the others", async ({ mount, page }) => {
  const component = await mount("plugins-pairing--devices")
  await expect(component.getByText("Robin’s Pixel 9", { exact: true })).toBeVisible()
  await expect(component.getByText("Last used 3 minutes ago")).toBeVisible()
  await expect(component.getByText("Not used yet")).toBeVisible()

  await component.getByRole("button", { name: "Remove Robin’s Pixel 9" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Remove Robin’s Pixel 9?")).toBeVisible()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(component.getByText("Robin’s Pixel 9", { exact: true })).toBeVisible()

  await component.getByRole("button", { name: "Remove Robin’s Pixel 9" }).click()
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(component.getByText("Robin’s Pixel 9", { exact: true })).toHaveCount(0)
  await expect(component.getByText("iPhone", { exact: true })).toBeVisible()

  await component.getByRole("button", { name: "Remove all" }).click()
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await expect(component.getByText("Older phones", { exact: true })).toHaveCount(0)
  await expect(component.getByText("iPhone", { exact: true })).toBeVisible()
})

test("changing the password too takes every device off", async ({ mount, page }) => {
  const component = await mount("plugins-pairing--devices")
  await component.getByRole("button", { name: "Remove iPhone" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByText("Someone may have used it: change the password too").click()
  await dialog.getByRole("button", { name: "Remove and change password" }).click()
  await expect(dialog).toHaveCount(0, { timeout: 10_000 })
  await expect(component.getByText("No device is paired")).toBeVisible()
})

test("a removal that fails says so and keeps the device", async ({ mount, page }) => {
  const component = await mount("plugins-pairing--remove-fails")
  await component.getByRole("button", { name: "Remove iPhone" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await expect(dialog.getByRole("alert")).toHaveText("That did not work completely. Try again.")
  await expect(component.getByText("iPhone", { exact: true })).toBeAttached()
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(component.getByText("iPhone", { exact: true })).toHaveCount(0)
})

test("a removal under way cannot be cancelled, and says so when it fails after Escape", async ({ mount, page }) => {
  const component = await mount("plugins-pairing--remove-fails")
  await component.getByRole("button", { name: "Remove iPhone" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled()
  await expect(dialog.getByRole("button", { name: "Removing…" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText("iPhone may still be in. Remove it again.")).toBeVisible()
  await expect(component.getByText("iPhone", { exact: true })).toBeAttached()
})

test("Pair a Phone through an address of one's own asks for it first, then shows the code", async ({
  mount,
  page,
}, info) => {
  const component = await mount("plugins-pairing--pair-address")
  await expect(component.getByRole("img", { name: "Pairing QR code" })).toHaveCount(0)
  await component.getByRole("textbox").fill("https://computer.example.com")
  await page.screenshot({ path: info.outputPath("pair-address.png") })
  await page.keyboard.press("Enter")
  await expect(component.getByRole("img", { name: "Pairing QR code" })).toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: info.outputPath("pair-address-code.png") })
})

for (const story of ["pair-known-address", "pair-tailscale"])
  test(`${story}: the code comes by itself, through nobody else's service`, async ({ mount, page }, info) => {
    const component = await mount(`plugins-pairing--${story}`)
    await expect(component.getByRole("img", { name: "Pairing QR code" })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/opentunnel/i)).toHaveCount(0)
    await page.screenshot({ path: info.outputPath(`${story}.png`) })
  })
