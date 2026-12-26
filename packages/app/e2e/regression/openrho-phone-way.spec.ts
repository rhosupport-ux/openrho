import { expect, test, type Page, type TestInfo } from "@playwright/test"
import { draftHref, SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"
import { openPlace } from "../utils/openrho-frame"

// The phone comes in through the person's own RHOBEAR account, or a way of their own. Nobody else's service carries it.

type Remote = {
  account: string
  machine: { id: string; name: string } | null
  online: boolean | null
  removed: boolean
  enabled: boolean
  ask?: "first" | "told"
}

const DRAFT = "draft_phone"

const off: Remote = { account: "acc", machine: null, online: null, removed: false, enabled: false }

/** The engine's two answers. After a yes our server knows this computer on the second look, as in life. */
async function start(
  page: Page,
  input: { remote: Remote | null; gone?: boolean; desktop?: boolean; silent?: boolean },
) {
  const seen = { remote: input.remote, gone: input.gone === true, yes: 0, told: 0, looks: 0 }
  const login = { id: "cred_before" }

  const workspace = await mockWorkspace(page, {
    name: "Phone",
    integrations: () => [
      {
        id: "rhobear",
        name: "RHOBEAR",
        methods: [{ type: "oauth", id: "email", label: "Email me a sign-in link" }],
        connections: [{ type: "credential", id: login.id, method: "oauth", label: "E2E" }],
      },
    ],
    seed: { tabs: [{ draft: DRAFT, directory: "C:/OpenRho/Phone" }] },
  })

  await page.route("**/api/experimental/rhobear/remote", async (route) => {
    if (route.request().method() === "PUT") {
      seen.yes++

      if (seen.remote) seen.remote = { ...seen.remote, enabled: true, ask: undefined }
    } else if (!input.silent && seen.remote?.enabled && ++seen.looks > 1)
      seen.remote = { ...seen.remote, machine: { id: "mch", name: "Studio PC" }, online: true }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(seen.remote) })
  })
  await page.route("**/api/experimental/rhobear/remote/old", async (route) => {
    if (route.request().method() === "DELETE") {
      seen.told++
      seen.gone = false
    }

    await route.fulfill({ json: { gone: seen.gone } })
  })
  // Pair a Phone by an own address needs the desktop app, so its window is this one's.
  const window = new URLSearchParams({ server: SERVER, mode: "ready", path: "/", pairing: "on" })
  await page.goto(input.desktop ? `/e2e/utils/settings-wsl.html?${window}` : draftHref(DRAFT))

  /** The person signs in to RHOBEAR, wherever in the app they did it. */
  const signsIn = async () => {
    seen.remote = off
    login.id = "cred_after"
    await workspace.push([
      {
        id: "evt_signed_in",
        created: Date.now(),
        type: "integration.updated",
        location: { directory: workspace.directory },
        data: {},
      },
    ])
  }

  return Object.assign(seen, { signsIn })
}

async function openPair(page: Page) {
  // The start page opens a new chat of its own, which closes a place opened before it.
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await openPlace(page, "Machines")
  await page.getByRole("button", { name: "Pair a Phone" }).click()
  await expect(page.getByRole("heading", { name: "Pair a Phone" })).toBeVisible()
}

/** Day and night, and no word of the old service in either. */
async function picture(page: Page, info: TestInfo, name: string) {
  await expect(page.getByText(/opentunnel/i)).toHaveCount(0)

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme })
    await page.waitForTimeout(700)
    await page.screenshot({ path: info.outputPath(`${name}-${colorScheme}.png`) })
  }
}

test("signed out: one sentence, Sign in to pair, and the two ways of one's own beside it", async ({ page }, info) => {
  const seen = await start(page, { remote: null, desktop: true })
  await openPair(page)
  const place = page.locator(".or-pair")
  await expect(place).toContainText("Your phone finds this computer by your RHOBEAR account.")
  await expect(place.getByRole("button", { name: "Sign in to pair" })).toBeVisible()
  await expect(place.getByRole("button", { name: "Use Tailscale" })).toBeVisible()
  await expect(place.getByRole("button", { name: "Use an address" })).toBeVisible()
  await picture(page, info, "signed-out")
  expect(seen.yes).toBe(0)
})

test("signed in: nothing is on before the yes; after it the phone's list has this computer by name", async ({
  page,
}, info) => {
  const seen = await start(page, { remote: off, desktop: true })
  await openPair(page)
  const place = page.locator(".or-pair")
  const yes = place.getByRole("button", { name: "Let my phone in", exact: true })
  await expect(yes).toBeVisible()
  await expect(place).toContainText("our own server, which can read what passes")
  await page.waitForTimeout(2_500)
  expect(seen.yes).toBe(0)
  await picture(page, info, "ask")

  await yes.click()
  await expect(place).toContainText("Your phone can reach this computer")
  await expect(place).toContainText("Open OpenRho on your phone and sign in with the same account.")
  await expect(place).toContainText("This computer is in your list as Studio PC.")
  expect(seen.yes).toBe(1)
  await picture(page, info, "ready")
})

test("our server does not answer: after half a minute the page says so, and that OpenRho keeps trying", async ({
  page,
}, info) => {
  test.slow()
  await start(page, { remote: { ...off, enabled: true }, desktop: true, silent: true })
  await openPair(page)
  const place = page.locator(".or-pair")
  await expect(place).toContainText("Connecting to your RHOBEAR account…")
  await expect(place).toContainText("Our server does not answer yet. OpenRho keeps trying.", { timeout: 45_000 })
  await expect(place).not.toContainText("Connecting to your RHOBEAR account…")
  await picture(page, info, "slow")
})

test("an own address left empty is refused and the field stays", async ({ page }) => {
  await start(page, { remote: off, desktop: true })
  await openPair(page)
  const place = page.locator(".or-pair")
  await place.getByRole("button", { name: "Use an address" }).click()
  await place.getByRole("textbox").fill("")
  await place.locator(".or-pair-form button[type=submit]").click()
  await expect(place.getByRole("alert")).toBeVisible()
  await expect(place.getByRole("textbox")).toBeVisible()
})

test("the old tunnel was on: one sentence, once, and the new way in one press", async ({ page }, info) => {
  const seen = await start(page, { remote: { ...off, ask: "first" }, gone: true })
  const card = page.getByRole("dialog", { name: "Your phone's old way in is gone. Here is the new one." })
  await expect(card).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await picture(page, info, "old-way")

  await card.getByRole("button", { name: "Use the new way" }).click()
  await expect(page.locator(".or-pair")).toContainText("This computer is in your list as Studio PC.")
  expect(seen.yes).toBe(1)
  expect(seen.told).toBeGreaterThan(0)

  await page.goto(draftHref(DRAFT))
  await expect(page.getByRole("button", { name: /^Places/ })).toBeVisible()
  await page.waitForTimeout(1_500)
  await expect(card).toHaveCount(0)
})

test("the old tunnel was on and nobody is signed in: the card's one button signs in", async ({ page }, info) => {
  const seen = await start(page, { remote: null, gone: true })
  const card = page.getByRole("dialog", { name: "Your phone's old way in is gone. Here is the new one." })
  await expect(card.getByRole("button", { name: "Sign in to pair" })).toBeVisible()
  await picture(page, info, "old-way-signed-out")
  // Closing it is an answer too: it is said once.
  await card.getByRole("button", { name: "Not now" }).click()
  await expect(card).toHaveCount(0)
  expect(seen.told).toBe(1)
  expect(seen.gone).toBe(false)
})

for (const no of [false, true])
  test(`Sign in to pair, the sign-in closed${no ? ", Not now: a later sign-in lets no phone in" : ": the same press goes on after a sign-in"}`, async ({
    page,
  }) => {
    const seen = await start(page, { remote: null, gone: true })
    const card = page.getByRole("dialog", { name: "Your phone's old way in is gone. Here is the new one." })
    await card.getByRole("button", { name: "Sign in to pair" }).click()
    // By name: the card under the sign-in may or may not be hidden from roles, so a count of dialogs is not steady.
    const signIn = page.getByRole("dialog", { name: "Connect RHOBEAR" })
    await expect(signIn).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(signIn).toHaveCount(0)
    expect(seen.yes).toBe(1)

    if (no) {
      await card.getByRole("button", { name: "Not now" }).click()
      await expect(card).toHaveCount(0)
    }

    const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/integration")
    await seen.signsIn()
    await read
    await page.waitForTimeout(2_000)
    expect(seen.yes).toBe(no ? 1 : 2)
    await expect(page.locator(".or-pair")).toHaveCount(no ? 0 : 1)
  })

test("after the yes, answers slower than the next look still say the phone can come in", async ({ page }) => {
  const seen = await start(page, { remote: off, desktop: true, silent: true })
  await openPair(page)
  let known = false
  await page.route("**/api/experimental/rhobear/remote", async (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    const json = known ? { ...off, enabled: true, machine: { id: "mch", name: "Studio PC" }, online: true } : seen.remote
    await new Promise((done) => setTimeout(done, 2_500))
    await route.fulfill({ json }).catch(() => undefined)
  })
  await page.locator(".or-pair").getByRole("button", { name: "Let my phone in", exact: true }).click()
  await expect(page.locator(".or-pair")).toContainText("Connecting to your RHOBEAR account…")
  known = true
  await expect(page.locator(".or-pair")).toContainText("Your phone can reach this computer", { timeout: 20_000 })
})

// The QR card stays white at night so a camera can read the code; what is written on it must be read there too.
test("at night the words under the pairing code are read on its white card", async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await start(page, { remote: off, desktop: true })
  await page.route("**/api/pair", (route) =>
    route.request().method() === "POST" ? route.fulfill({ json: { code: "482913", expires_in: 300 } }) : route.fallback(),
  )
  await openPair(page)
  const place = page.locator(".or-pair")
  await place.getByRole("button", { name: "Use an address" }).click()
  await place.getByRole("textbox", { name: "Pairing address" }).fill("https://pc.example.test")
  await place.getByRole("button", { name: "Save" }).click()

  const card = place.locator(".or-pair-code")
  const again = card.getByRole("button", { name: "New code" })
  await expect(again).toBeVisible()
  await card.screenshot({ path: info.outputPath("pair-card-night.png") })

  for (const words of [again, card.getByRole("timer")]) {
    const ratio = await words.evaluate((element) => {
      const light = (color: string) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((part) => Number(part) / 255)
          .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))

        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const ground = light(getComputedStyle(element.closest(".or-pair-code")!).backgroundColor)
      const ink = light(getComputedStyle(element).color)

      return (Math.max(ground, ink) + 0.05) / (Math.min(ground, ink) + 0.05)
    })
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  }
})
