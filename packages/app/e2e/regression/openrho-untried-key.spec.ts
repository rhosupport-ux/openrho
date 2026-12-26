import { expect, test } from "@playwright/test"
import { provider } from "../utils/app"
import { openDraft } from "../utils/workspace"

// A key found on the computer is tried once before a message goes to it, and a slow one must not leave Send looking
// dead: the box says what it waits for, and a second press sends.

const text = "Build a small shop page"

const input = {
  name: "UntriedKey",
  provider: provider({ id: "slow-model", name: "Slow Model" }),
  integrations: [
    {
      id: "rhobear",
      name: "RHOBEAR",
      methods: [],
      connections: [{ type: "credential", id: "cred_rhobear", method: "oauth", label: "E2E" }],
    },
    {
      id: "opencode",
      name: "A provider",
      methods: [],
      connections: [{ type: "credential", id: "cred_key", method: "key", label: "Key" }],
    },
  ],
}

test("a message pressed while its key is tried goes by itself once the key answers", async ({ page }) => {
  const answer = Promise.withResolvers<void>()
  const view = await openDraft(page, { ...input, onTry: () => answer.promise })
  await view.editor.fill(text)
  await page.locator('[data-action="composer-submit"]').click()
  await expect(page.getByText("Checking your keys", { exact: true })).toBeVisible()

  answer.resolve()
  await expect(page).toHaveURL(/\/session\/ses_/)
})

test("a key that does not answer says so, and Send again sends", async ({ page }) => {
  const view = await openDraft(page, { ...input, onTry: () => new Promise(() => {}) })
  await view.editor.fill(text)
  const send = page.locator('[data-action="composer-submit"]')
  await send.click()

  const line = page.getByText("Slow Model has not answered a first try yet. Press Send again to send it anyway.")
  await expect(line).toBeVisible()
  await expect(view.editor).toHaveText(text)
  await page.screenshot({ path: test.info().outputPath("unanswered.png") })

  await send.click()
  await expect(page).toHaveURL(/\/session\/ses_/)
})
