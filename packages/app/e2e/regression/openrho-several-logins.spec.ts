import { expect, test } from "@playwright/test"
import { setupTimeline } from "../utils/timeline"
import { openPlace } from "../utils/openrho-frame"

// Several ChatGPT logins stay signed in side by side: each by its address, one in use, each with a way out of its own.

const login = (id: string, label: string) => ({ type: "credential", id, method: "oauth", label })

type Login = ReturnType<typeof login> & { status?: { status: string; message: string } }

const openLogins = async (page: Parameters<typeof setupTimeline>[0], first: Login[]) => {
  const state = { connections: first }
  const activated: string[] = []
  await setupTimeline(page, {
    viewport: { width: 1280, height: 800 },
    integrations: () => [
      {
        id: "rhobear",
        name: "RHOBEAR",
        methods: [],
        connections: [login("cred_rhobear", "E2E")],
      },
      {
        id: "openai",
        name: "OpenAI",
        // The three ways the real one offers, in its order.
        methods: [
          { id: "chatgpt-token-sharing", type: "oauth", label: "Sign in with ChatGPT" },
          { id: "chatgpt-browser", type: "oauth", label: "Codex in the browser (the old way)" },
          { id: "chatgpt-headless", type: "oauth", label: "Codex device code (the old way)" },
        ],
        connections: state.connections,
      },
    ],
    onCredentialActivate: (id: string) => {
      activated.push(id)
      state.connections = state.connections.toSorted(
        (a, b) => Number(b.id === id) - Number(a.id === id),
      )
    },
  })
  await openPlace(page, "API keys")
  const panel = page.locator('[data-component="openrho-panel"]')
  await panel.getByText("OpenAI", { exact: true }).click()

  return { panel, activated, state }
}

test("each ChatGPT login stands by its address, and another one is used with one press", async ({ page }) => {
  const { panel, activated } = await openLogins(page, [
    login("cred_home", "home@example.com"),
    login("cred_work", "work@example.com"),
  ])

  await expect(panel.getByText("home@example.com", { exact: true })).toBeVisible()
  await expect(panel.getByText("In use", { exact: true })).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Add another login" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Sign in again" })).toHaveCount(0)
  await expect(panel.getByRole("button", { name: "Remove home@example.com" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Remove work@example.com" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Remove OpenAI" })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath("logins.png") })

  await panel.getByRole("button", { name: "Use this one" }).click()
  await expect(panel.getByText("Signed in as work@example.com")).toBeVisible()
  expect(activated).toEqual(["cred_work"])
})

test("one login can get a neighbour: the button goes straight to signing in", async ({ page }) => {
  const { panel } = await openLogins(page, [login("cred_home", "home@example.com")])
  await expect(panel.getByRole("button", { name: "Remove OpenAI" })).toBeVisible()
  const asked = page.waitForRequest((request) => request.method() === "POST" && /openai.*oauth/.test(request.url()))
  await panel.getByRole("button", { name: "Add another login" }).click()
  expect((await asked).postDataJSON()).toMatchObject({ methodID: "chatgpt-token-sharing" })
})

test("a login that ended says so, and is signed in again instead of getting a neighbour", async ({ page }) => {
  const { panel } = await openLogins(page, [
    { ...login("cred_home", "home@example.com"), status: { status: "needs_auth", message: "Ended" } },
    login("cred_work", "work@example.com"),
  ])

  await expect(panel.getByText("This sign-in has ended. Sign in again.")).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Sign in again" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Add another login" })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath("ended.png") })
})

test("a login that ended beside the one in use is signed in again from its own row", async ({ page }) => {
  // The server's order: the one in use first.
  const { panel, activated } = await openLogins(page, [
    login("cred_work", "work@example.com"),
    { ...login("cred_home", "home@example.com"), status: { status: "needs_auth", message: "Ended" } },
  ])

  await expect(panel.getByRole("button", { name: "Add another login" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Sign in again" })).toHaveCount(1)
  await page.screenshot({ path: test.info().outputPath("ended-beside.png") })
  const asked = page.waitForRequest((request) => request.method() === "POST" && /openai.*oauth/.test(request.url()))
  await panel.getByRole("button", { name: "Sign in again" }).click()
  await asked
  // The server renews the login in use: this one is that before the sign-in starts.
  expect(activated).toEqual(["cred_home"])
})

test("closing the sign-in without a login puts the one that was in use back", async ({ page }) => {
  const { panel, activated } = await openLogins(page, [
    login("cred_work", "work@example.com"),
    { ...login("cred_home", "home@example.com"), status: { status: "needs_auth", message: "Ended" } },
  ])

  const asked = page.waitForRequest((request) => request.method() === "POST" && /openai.*oauth/.test(request.url()))
  await panel.getByRole("button", { name: "Sign in again" }).click()
  await asked
  await page.keyboard.press("Escape")
  await expect.poll(() => activated).toEqual(["cred_home", "cred_work"])
  await expect(panel.getByText("Signed in as work@example.com")).toBeVisible()
})

test("a login that was signed in again stays the one in use", async ({ page }) => {
  const { panel, activated, state } = await openLogins(page, [
    login("cred_work", "work@example.com"),
    { ...login("cred_home", "home@example.com"), status: { status: "needs_auth", message: "Ended" } },
  ])

  const asked = page.waitForRequest((request) => request.method() === "POST" && /openai.*oauth/.test(request.url()))
  await panel.getByRole("button", { name: "Sign in again" }).click()
  await asked
  // The server put a new row in the ended one's place.
  state.connections = [login("cred_new", "home@example.com"), login("cred_work", "work@example.com")]
  await page.keyboard.press("Escape")
  await expect(panel.getByText("Signed in as home@example.com")).toBeVisible()
  await expect(panel.getByRole("button", { name: "Sign in again" })).toHaveCount(0)
  expect(activated).toEqual(["cred_home"])
})
