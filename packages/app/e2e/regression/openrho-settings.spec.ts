import { expect, test } from "@playwright/test"
import { holdRoute, provider, sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// OpenRho's frame shows its settings entries (the chat's account button, the sidebar's links) before a chat's
// messages load, and without OpenRho's titlebar, whose settings button registered the command they run.

test("the gear opens settings while the chat itself is still loading", async ({ page }) => {
  const workspace = await mockWorkspace(page, { name: "Held chat" })
  const id = workspace.sessions[0]!.id
  const chat = await holdRoute(page, (url) => url.pathname === `/api/session/${id}`, { method: "GET" })

  await page.goto(sessionHref(id))
  await chat.arrived
  await expect(page.getByRole("heading", { name: "Held chat" })).toBeVisible()
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  chat.release()
})

// Black is what a person starts with. Violet, the look before it, is one press away and stays after a restart.
test("the buttons are black until a person picks Violet, at once and after a restart", async ({ page }) => {
  const workspace = await mockWorkspace(page, { name: "Buttons" })
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("tab", { name: "Look", exact: true }).click()

  const buttons = page.getByRole("radiogroup", { name: "Buttons" })
  const root = page.locator("html")
  await expect(buttons.getByRole("radio", { name: "Black" })).toBeChecked()
  await expect(root).toHaveCSS("--rb-fill", "#1d1d1f")

  await buttons.getByRole("radio", { name: "Violet" }).click()
  await expect(root).toHaveCSS("--rb-fill", "#6d5bd0")

  await page.reload()
  await expect(buttons.getByRole("radio", { name: "Violet" })).toBeChecked()
  await expect(root).toHaveCSS("--rb-fill", "#6d5bd0")
})

// The walk of 2.5.8: "Add credit" opened the website signed out, and Settings had no way to add credit at all. The app
// now asks for the payment page with its own sign-in, and the credit shows without anything pressed in the browser.

test("credit is added from the left bar and shows by itself after paying", async ({ page }, info) => {
  let balance = 0
  const catalog = provider()

  const workspace = await mockWorkspace(page, {
    name: "Buy credit",
    rhobearCredit: () => balance,
    provider: {
      ...catalog,
      all: [...catalog.all, { id: "rhobear", name: "RHOBEAR · $0.00 left", models: catalog.all[0]!.models }],
      connected: [...catalog.connected, "rhobear"],
    },
  })

  await page.addInitScript(() => {
    window.open = (url) => ((document.documentElement.dataset.opened = String(url)), null)
  })

  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await page.getByRole("button", { name: "Add credit", exact: true }).click()

  const dialog = page.getByRole("dialog").filter({ hasText: "sign in first" })
  await expect(dialog.getByText("Credit does not expire and is not refundable.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("2-amount.png") })
  await dialog.getByRole("button", { name: "Add $10 credit" }).click()
  await expect(page.locator("html")).toHaveAttribute("data-opened", "https://checkout.stripe.com/c/pay/cs_e2e")
  await expect(dialog.getByRole("status")).toContainText("Waiting for your payment")
  await page.screenshot({ path: info.outputPath("3-waiting.png") })

  // Paid in the browser; nothing is pressed there or here.
  balance = 10
  await expect(page.getByText("Credit added: $10.00 left")).toBeVisible({ timeout: 10_000 })
  await expect(dialog).toBeHidden()
  await page.screenshot({ path: info.outputPath("4-added.png") })
})

// The orb changes the same rules: they stand in the engine, so Settings shows them as somebody else left them.
test("how agents may reach the person is changed in Settings and stays, and the orb's change shows", async ({
  page,
}) => {
  const workspace = await mockWorkspace(page, {
    name: "Reach",
    noticeRules: {
      agents: [{ agent: "build", ring: "call" }],
      kinds: { call: { on: true }, note: { on: true } },
      quiet: { on: false, from: 1320, to: 420 },
    },
  })

  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("tab", { name: "Notifications", exact: true }).click()

  const quiet = page.getByRole("switch", { name: "Quiet hours" })
  await expect(page.getByLabel("Quiet from")).toBeDisabled()
  await page.locator('[data-action="settings-reach-quiet"] [data-slot="switch-control"]').click()
  await expect(quiet).toBeChecked()
  await page.getByLabel("Quiet from").fill("21:30")
  await page.getByLabel("Quiet from").blur()

  await page.getByRole("button", { name: "Rho May Call" }).click()
  await page.getByRole("option", { name: "Only Notes" }).click()
  await expect(page.getByText("It leaves notes and never calls")).toBeVisible()

  await page.reload()
  await expect(quiet).toBeChecked()
  await expect(page.getByLabel("Quiet from")).toHaveValue("21:30")
  await expect(page.getByText("It leaves notes and never calls")).toBeVisible()

  // A time that was not saved does not stay in the field as if it were.
  const door = "**/api/experimental/notice-rules/quiet"
  await page.route(door, (route) => (route.request().method() === "PUT" ? route.abort() : route.fallback()))
  await page.getByLabel("Quiet from").fill("23:45")
  await page.getByLabel("Quiet from").blur()
  await expect(page.getByText("Request failed")).toBeVisible()
  await expect(page.getByLabel("Quiet from")).toHaveValue("21:30")
  await page.unroute(door)

  // From the orb, while Settings is open.
  await page.evaluate(
    (server) =>
      fetch(`${server}/api/experimental/notice-rules/quiet`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ on: false, from: 1290, to: 420 }),
      }),
    workspace.server,
  )
  await workspace.push([{ id: "evt_reach", type: "notice-rules.updated", data: {} }])
  await expect(quiet).not.toBeChecked()
})
