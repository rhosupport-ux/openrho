import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

test.describe("the sign-in card", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-sign-in--fresh-install")
    await expect(page.getByRole("heading", { name: "Pick a model to start" })).toBeVisible()
  })

  test("Sign in with RHOBEAR opens RHOBEAR's sign-in alone", async ({ page }) => {
    await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()
    const dialog = page.getByRole("dialog")
    // Its one method starts at once: the browser sign-in for RHOBEAR.
    await expect(dialog).toContainText("sign in to RHOBEAR")
    // Opened for RHOBEAR alone: the provider list is not one step back.
    await expect(dialog.getByText("Anthropic", { exact: true })).toHaveCount(0)
  })

  test("Other ways to connect opens the whole provider list", async ({ page }) => {
    await page.getByRole("button", { name: "Other ways to connect" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("Anthropic", { exact: true })).toBeVisible()
    await expect(dialog.getByText("RHOBEAR", { exact: true })).toBeVisible()
  })
})

test("asking for an emailed link says where it went and can send it again", async ({ mount, page }) => {
  await mount("app-dialog-connect-provider--email-link")
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox").fill("sam@example.com")
  await dialog.getByRole("button", { name: "Continue" }).click()

  // It names the address from the first moment, and says "check" only once the link was sent.
  await expect(dialog).toContainText("Sending a sign-in link to sam@example.com")
  await expect(dialog.getByRole("heading", { name: "Check your email" })).toBeVisible()
  await expect(dialog).toContainText("sam@example.com")

  await dialog.getByRole("button", { name: "Send again" }).click()
  await expect(dialog).toContainText("Sending a sign-in link to sam@example.com")
  await expect(dialog.getByRole("heading", { name: "Check your email" })).toBeVisible()
})

test("a connect dialog that fails to load says so instead of doing nothing", async ({ mount, page }) => {
  // The dialog is loaded on the first click; refuse that load.
  await page.route(/providers\/connect\/dialog\.tsx/, (route) => route.abort())
  await mount("app-openrho-sign-in--fresh-install")
  await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()
  await expect(page.getByRole("alert")).toHaveText("The sign-in didn't open. Try again.")
})

test.describe("the new chat", () => {
  test("a fresh install with nothing connected asks for the RHOBEAR sign-in", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install")
    await expect(page.getByRole("button", { name: "Sign in with RHOBEAR" })).toBeVisible()
  })

  test("signing in with RHOBEAR takes a fresh install from the card to the new chat", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install-signs-in")
    await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()

    // The sign-in finishes, its connection lands in the refreshed list, and the card gives way to the chat.
    await expect(page.locator('[data-component="openrho-sign-in"]')).toHaveCount(0, { timeout: 15_000 })
    await expect(page.locator('[data-component="new-session"]')).toBeVisible()
    await expect(page.getByRole("textbox", { name: "Prompt" })).toBeVisible()
  })

  test("with a connection it is the usual new chat, no sign-in card", async ({ mount, page }) => {
    await mount("app-new-session-draft--main-checkout")
    await expect(page.locator('[data-component="new-session"]')).toBeVisible()
    await expect(page.locator('[data-component="openrho-sign-in"]')).toHaveCount(0)
  })
})

test("at phone width a fresh install with nothing connected still asks for the RHOBEAR sign-in, not a dead composer", async ({
  mount,
  page,
}) => {
  // On purpose: the card is not part of OpenRho's frame. Without it a phone-width fresh install has no way to send.
  await page.setViewportSize({ width: 390, height: 844 })
  await mount("app-new-session-draft--fresh-install")
  await expect(page.locator('[data-component="openrho-sign-in"]')).toBeVisible()
  await expect(page.getByRole("button", { name: "Sign in with RHOBEAR" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Other ways to connect" })).toBeVisible()
  const card = await page.locator(".openrho-sign-in-card").boundingBox()
  expect(card && card.x >= 0 && card.x + card.width <= 390).toBe(true)
})

test.describe("paste a key", () => {
  const paste = async (page: Page, key: string) => {
    await page.getByLabel("Paste an API key").fill(key)
    await page.getByRole("button", { name: "Test and use" }).click()
  }

  test("a key that works is recognised, tried, and opens the chat with no account", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install")
    await page.getByLabel("Paste an API key").fill("sk-ant-lab-works")
    await expect(page.getByLabel("Provider")).toHaveValue("anthropic")
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.locator('[data-component="openrho-sign-in"]')).toHaveCount(0, { timeout: 20_000 })
    await expect(page.getByRole("textbox", { name: "Prompt" })).toBeVisible()
  })

  test("a key the provider rejects says so, is not kept, and the start screen stays", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install")
    await paste(page, "sk-ant-lab-dead")
    await expect(page.getByRole("alert")).toContainText("Anthropic rejected this key, so it was not kept.")
    await expect(page.getByLabel("Provider")).toHaveValue("anthropic")
    await expect(page.locator('[data-component="openrho-sign-in"]')).toBeVisible()
  })

  test("a key whose account has no credit says that, not that the key is wrong", async ({ mount, page }) => {
    await mount("app-openrho-sign-in--fresh-install")
    await paste(page, "sk-ant-lab-empty")
    await expect(page.getByRole("alert")).toContainText("Anthropic accepted the key, but its account has no credit.")
  })

  test("a key that could be anyone's asks whose it is", async ({ mount, page }) => {
    await mount("app-openrho-sign-in--fresh-install")
    await page.getByLabel("Paste an API key").fill("lab-works")
    await expect(page.getByRole("button", { name: "Test and use" })).toBeDisabled()
    await page.getByLabel("Provider").selectOption({ label: "Anthropic" })
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.getByText("Anthropic answered.")).toBeVisible({ timeout: 20_000 })
  })
})

test("with every key on this computer dead, the note names them all and offers both ways on", async ({
  mount,
  page,
}) => {
  await mount("app-openrho-sign-in--all-refused")
  const notice = page.locator('[data-component="openrho-all-refused"]')
  await expect(notice).toContainText("The keys found on this computer (Chutes, Deep Infra) don't work any more.")
  await expect(notice.getByRole("button", { name: "Sign in with RHOBEAR" })).toBeVisible()
  await notice.getByRole("button", { name: "Add an API key" }).click()
  await expect(page.getByRole("dialog", { name: "Add an API key" })).toBeVisible()
})

test("over a model whose provider refuses, the new chat says why and offers a key or a sign-in", async ({
  mount,
  page,
}) => {
  await mount("app-openrho-sign-in--refused")
  const notice = page.locator('[data-component="openrho-refused"]')
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText("Chutes says this account has no credit")
  await expect(notice.getByRole("button", { name: "Sign in" })).toBeVisible()
  await notice.getByRole("button", { name: "Add an API key" }).click()
  await expect(page.getByRole("dialog", { name: "Add an API key" })).toBeVisible()
})

test("a message no model can take says why and stays: signed in, the way on is the models, not another sign-in", async ({
  mount,
  page,
}) => {
  await mount("app-openrho-sign-in--no-model")
  const note = page.getByRole("alert")
  await expect(note).toContainText("You're signed in. Getting your models.")
  await expect(note.getByRole("button", { name: "Ask again now" })).toBeVisible()
  await expect(note.getByRole("button", { name: "Sign in" })).toHaveCount(0)
  await expect(note.getByRole("button", { name: "Add an API key" })).toBeVisible()
})

test("models that could not be read for 20 seconds: sign in again, with the button that does it", async ({
  mount,
  page,
}) => {
  await page.clock.install()
  await mount("app-openrho-sign-in--no-model-failed")
  const note = page.getByRole("alert")
  await expect(note).toContainText("You're signed in. Getting your models.")
  await page.clock.runFor(15_000)
  await expect(note.getByRole("button", { name: "Sign in again" })).toHaveCount(0)
  await page.clock.runFor(10_000)
  await expect(note).toContainText("You're signed in, but your models didn't come.")
  await expect(note.getByRole("button", { name: "Ask again now" })).toHaveCount(0)
  await note.getByRole("button", { name: "Sign in again" }).click()
  await expect(page.getByRole("dialog")).toContainText("sign in to RHOBEAR")
})

test("on a narrow window the words get the whole width, and the buttons go under them", async ({ mount, page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await mount("app-openrho-sign-in--no-model")
  const note = page.getByRole("alert")
  const words = await note.getByText("You're signed in.").boundingBox()
  const button = await note.getByRole("button", { name: "Add an API key" }).boundingBox()
  expect(words!.width).toBeGreaterThan(200)
  expect(button!.y).toBeGreaterThanOrEqual(words!.y + words!.height)
})

test("a slow computer is not told to sign in again, however long its first list takes", async ({ mount, page }) => {
  await page.clock.install()
  await mount("app-openrho-sign-in--no-model")
  const note = page.getByRole("alert")
  await expect(note).toContainText("You're signed in. Getting your models.")
  await page.clock.runFor(180_000)
  await expect(note).toContainText("You're signed in. Getting your models.")
  await expect(note.getByRole("button", { name: "Sign in again" })).toHaveCount(0)
})

test("a message no model can take offers the sign-in to a person who is not signed in", async ({ mount, page }) => {
  await mount("app-openrho-sign-in--no-model-signed-out")
  const note = page.getByRole("alert")
  await expect(note).toContainText("Pick what answers you first")
  await expect(note.getByRole("button", { name: "Sign in" })).toBeVisible()
})

test("each way to sign in with RHOBEAR wears its maker's mark", async ({ mount, page }, info) => {
  await mount("app-dialog-connect-provider--rhobear-ways")
  const dialog = page.getByRole("dialog")
  const drawing = (name: string) =>
    dialog.getByRole("button", { name }).or(dialog.getByRole("radio", { name })).locator("svg").first().innerHTML()

  await expect(dialog.getByText("Sign in with Apple")).toBeVisible()
  await page.screenshot({ path: info.outputPath("sign-in-ways.png") })
  const drawn = await Promise.all(["Apple", "Google", "GitHub", "Email me"].map(drawing))

  expect(new Set(drawn).size).toBe(4)
})
