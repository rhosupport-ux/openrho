import { expect, test, type Page } from "@playwright/test"
import { provider } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

test.use({ viewport: { width: 1440, height: 900 } })

const agent = (id: string, name: string, more: object = {}) => ({
  id,
  name,
  mode: "all",
  hidden: false,
  request: { settings: {}, headers: {}, body: {} },
  permissions: [],
  ...more,
})

/** Somebody in Chat with two agents of their own: Duke has a model set, Vera has none. */
const open = async (page: Page, created: object[] = []) => {
  await mockWorkspace(page, {
    name: "OwnAgent",
    sessions: [],
    provider: provider({ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }, { id: "gamma", name: "Gamma" }),
    onSessionCreate: (body) => void created.push(body),
    ownAgents: [
      agent("chat", "Chat", { mode: "primary" }),
      agent("duke", "Duke", { model: { providerID: "opencode", id: "beta" } }),
      agent("vera", "Vera"),
    ],
  })
  await page.goto("/")
  await page.locator(".openrho-sides").getByRole("button", { name: "Chat", exact: true }).click()
}

const who = (page: Page, name: string) => page.locator(".or-chat-with").getByText(name, { exact: true })
const pill = (page: Page) => page.locator(".or-pill-model")
const pick = async (page: Page, name: string) => {
  await pill(page).click()
  await page.locator(".or-pick").filter({ hasText: name }).getByText(name, { exact: true }).click()
}

test("in Chat each agent of the person's own has its own model, and it stays", async ({ page }) => {
  await open(page)
  await expect(pill(page)).toContainText("Alpha")

  await who(page, "Duke").click()
  await expect(pill(page)).toContainText("Beta")
  await expect(page.getByText("Duke remembers only its own chats.")).toBeVisible()

  // What is picked with one of them changes nobody else's.
  await who(page, "Vera").click()
  await expect(pill(page)).toContainText("Alpha")
  await pick(page, "Gamma")
  await expect(pill(page)).toContainText("Gamma")
  await who(page, "Rho").click()
  await expect(pill(page)).toContainText("Alpha")
  await who(page, "Duke").click()
  await expect(pill(page)).toContainText("Beta")

  // Also after a restart, in a new chat.
  await page.reload()
  await page.locator(".openrho-new").click()
  await expect(pill(page)).toContainText("Beta")
  await who(page, "Vera").click()
  await expect(pill(page)).toContainText("Gamma")
  await who(page, "Rho").click()
  await expect(pill(page)).toContainText("Alpha")
})

test("a chat sent to an agent of the person's own starts on that agent's model", async ({ page }) => {
  const created: object[] = []
  await open(page, created)
  await who(page, "Duke").click()
  await expect(pill(page)).toContainText("Beta")
  await page.locator('[data-component="composer-editor"]').fill("What about the boat?")
  await page.keyboard.press("Enter")
  await expect.poll(() => created.length).toBe(1)
  expect(created[0]).toMatchObject({
    agent: "chat",
    metadata: { chatAgent: "duke" },
    model: { providerID: "opencode", id: "beta" },
  })
})
