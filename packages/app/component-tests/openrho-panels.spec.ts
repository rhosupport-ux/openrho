import { expect, test } from "../../lab/playwright/test"
import type { Page } from "@playwright/test"
import standings from "../src/openrho/market/model-standings.json" with { type: "json" }

const row = (page: Page, label: string) => page.locator(".rb-li").filter({ hasText: label })

const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text })

// A notice that is replaced leaves with an animation, so its button stays a moment: click once only the live one is left.
const revokeAgain = async (page: Page) => {
  const button = page.getByRole("button", { name: "Revoke again" })

  await expect(button).toHaveCount(1)
  await button.click()
}

const reopen = async (page: Page) => {
  await page.getByRole("button", { name: "Open it again" }).click()
}

test.describe("RHOBEAR keys", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-panels--credit")
    await expect(row(page, "CI runner")).toBeVisible()
  })

  test("a new key's secret shows once, with the key in the list", async ({ page }) => {
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await page.getByRole("button", { name: /^New key/ }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    await expect(row(page, "Studio PC")).toBeVisible()
  })

  // Every state a key made here can be in, and the test that holds it:
  //   made, the page open .......................... shown until Done: "a new key's secret shows once"
  //   not made (refused, signed out) ............... no key: "the cloud refuses to make", "turns out signed out"
  //   made after the page was left ................. unseen, revoked: "...after the page was left is revoked"
  //   unseen, revoke fails, its account lists it ... kept, notice: "...whose revoke fails (unreachable|signed-out|refused)"
  //   unseen, revoke fails, list can't be read ..... kept: "...the list can't be read"
  //   unseen, revoke fails, list incomplete ........ kept: "...a list that is not the whole account"
  //   unseen, revoked but the answer lost .......... gone: "...whose answer was lost"
  //   unseen, revoked by hand since ................ gone on Revoke again: "...revoked by hand"
  //   unseen, other account signed in at retry ..... kept, sign back in: "...until its own account is signed in again"
  //   unseen, account switched after the revoke .... kept, sign back in: "...switches between the revoke and the list"
  //   unseen, account switched before it was made .. kept, sign back in: "...switches while the key is being made"
  //   two unseen keys with one name ................ both kept, both end: "two unseen keys with the same name"

  // The lab's cloud makes "Slow laptop" only when the test says so.
  const makeSlowKey = async (page: Page) => {
    await page.getByRole("button", { name: /^New key/ }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Slow laptop")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByRole("button", { name: "Make key" })).toBeDisabled()
  }

  const cloudMakesKey = (page: Page) =>
    page.evaluate(() =>
      // SAFETY: the lab's cloud sets `openrhoMakeKey` while it holds a "Slow laptop" key; until then this does nothing.
      (window as Window & { openrhoMakeKey?: () => void }).openrhoMakeKey?.(),
    )

  test("a key the cloud makes after the page was left is revoked, since nobody saw its secret", async ({ page }) => {
    await makeSlowKey(page)
    await page.getByRole("button", { name: "Back to chat" }).click()
    await cloudMakesKey(page)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
  })

  // A revoke of a key nobody saw that fails outlives the panel: it stays on screen until a Revoke again goes through.
  for (const answer of ["unreachable", "signed-out", "refused"] as const) {
    test(`a key nobody saw whose revoke fails (${answer}) stays on screen until Revoke again works`, async ({
      page,
    }) => {
      await page.evaluate(
        // SAFETY: the lab's cloud reads `openrhoRevokeAnswer` once, for the next revoke, and then clears it.
        (value) => Object.assign(window, { openrhoRevokeAnswer: value }),
        answer,
      )
      await makeSlowKey(page)
      await page.getByRole("button", { name: "Back to chat" }).click()
      await cloudMakesKey(page)
      const notice = page.getByText("Couldn't revoke “Slow laptop”")
      await expect(notice).toBeVisible()
      await revokeAgain(page)
      await expect(notice).toHaveCount(0)
      await reopen(page)
      await expect(row(page, "CI runner")).toBeVisible()
      await expect(row(page, "Slow laptop")).toHaveCount(0)
    })
  }

  const failNextRevoke = (page: Page, answer: "unreachable" | "lost" | "switch") =>
    page.evaluate(
      // SAFETY: the lab's cloud reads `openrhoRevokeAnswer` once, for the next revoke, and then clears it.
      (value) => Object.assign(window, { openrhoRevokeAnswer: value }),
      answer,
    )

  const unseenKey = async (page: Page) => {
    await makeSlowKey(page)
    await page.getByRole("button", { name: "Back to chat" }).click()
    await cloudMakesKey(page)
  }

  // Revokes run against the lab's cloud at once; this gives a notice that would come back time to show.
  const settle = (page: Page) => page.waitForTimeout(500)

  const signedInAs = (page: Page, who: "other" | undefined) =>
    // SAFETY: the lab's cloud reads `openrhoSignedInAs` on every account call.
    page.evaluate((value) => Object.assign(window, { openrhoSignedInAs: value }), who)

  const nextList = (page: Page, answer: "incomplete" | "down") =>
    // SAFETY: the lab's cloud reads `openrhoListAnswer` once, for the next key list, and then clears it.
    page.evaluate((value) => Object.assign(window, { openrhoListAnswer: value }), answer)

  // Ends with the key revoked on its own account, and nothing left on screen.
  const revokedOnItsAccount = async (page: Page) => {
    await signedInAs(page, undefined)
    await revokeAgain(page)
    await settle(page)
    await expect(page.getByText(/Couldn't revoke/)).toHaveCount(0)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
  }

  test("two unseen keys with the same name whose revokes fail are both kept, and Revoke again ends both", async ({
    page,
  }) => {
    await failNextRevoke(page, "unreachable")
    await unseenKey(page)
    await expect(page.getByText("Couldn't revoke “Slow laptop”")).toBeVisible()
    await failNextRevoke(page, "unreachable")
    await reopen(page)
    await unseenKey(page)
    const notice = page.getByText("Couldn't revoke 2 keys whose secret was never shown")
    await expect(notice).toBeVisible()
    await expect(page.getByText("Couldn't revoke “Slow laptop”")).toHaveCount(0)
    await revokeAgain(page)
    await expect(notice).toHaveCount(0)
    await settle(page)
    await expect(page.getByText(/Couldn't revoke/)).toHaveCount(0)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
  })

  test("a Revoke again that goes through while the panel is open takes the key off its list", async ({ page }) => {
    await failNextRevoke(page, "unreachable")
    await unseenKey(page)
    await reopen(page)
    await expect(row(page, "Slow laptop")).toBeVisible()
    await revokeAgain(page)
    await expect(row(page, "Slow laptop")).toHaveCount(0)
  })

  test("Revoke again on a key since revoked by hand clears the notice instead of failing again", async ({ page }) => {
    await failNextRevoke(page, "unreachable")
    await unseenKey(page)
    await reopen(page)
    await row(page, "Slow laptop").getByRole("button", { name: "Revoke" }).click()
    await row(page, "Slow laptop").getByRole("button", { name: "Revoke key" }).click()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
    await revokeAgain(page)
    await settle(page)
    await expect(page.getByText(/Couldn't revoke/)).toHaveCount(0)
  })

  // A key's cleanup is bound to the account that made it: another account's list, or its 404, proves nothing about it.
  test("a key nobody saw stays until its own account is signed in again and the revoke goes through", async ({
    page,
  }) => {
    await failNextRevoke(page, "unreachable")
    await unseenKey(page)
    await expect(page.getByText("Couldn't revoke “Slow laptop”")).toBeVisible()
    await signedInAs(page, "other")
    await revokeAgain(page)
    await expect(page.getByText(/Sign back in to the RHOBEAR account you made it with/)).toBeVisible()
    await signedInAs(page, undefined)
    await revokeAgain(page)
    await settle(page)
    await expect(page.getByText(/Couldn't revoke/)).toHaveCount(0)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
  })

  test("a key nobody saw whose revoke fails stays when the list can't be read", async ({ page }) => {
    await failNextRevoke(page, "unreachable")
    await nextList(page, "down")
    await unseenKey(page)
    await expect(page.getByText("Couldn't revoke “Slow laptop”")).toBeVisible()
    await revokedOnItsAccount(page)
  })

  test("a key nobody saw whose revoke fails stays when a list that is not the whole account leaves it out", async ({
    page,
  }) => {
    await failNextRevoke(page, "unreachable")
    await nextList(page, "incomplete")
    await unseenKey(page)
    await expect(page.getByText("Couldn't revoke “Slow laptop”")).toBeVisible()
    await revokedOnItsAccount(page)
  })

  test("a key nobody saw stays when the account switches between the revoke and the list", async ({ page }) => {
    await failNextRevoke(page, "switch")
    await unseenKey(page)
    await expect(page.getByText(/Sign back in to the RHOBEAR account you made it with/)).toBeVisible()
    await revokedOnItsAccount(page)
  })

  test("a key nobody saw stays when the account switches while the key is being made", async ({ page }) => {
    await makeSlowKey(page)
    await page.getByRole("button", { name: "Back to chat" }).click()
    await signedInAs(page, "other")
    await cloudMakesKey(page)
    await expect(page.getByText(/Sign back in to the RHOBEAR account you made it with/)).toBeVisible()
    await revokedOnItsAccount(page)
  })

  test("a revoke that went through but whose answer was lost raises no notice", async ({ page }) => {
    await failNextRevoke(page, "lost")
    await unseenKey(page)
    await settle(page)
    await expect(page.getByText(/Couldn't revoke/)).toHaveCount(0)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
  })

  test("a key the cloud refuses to make says so where it was asked for, and leaves the list as it was", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /^New key/ }).click()
    const sheet = page.getByRole("dialog", { name: "New key" })
    await expect(sheet.getByRole("button", { name: "Make key" })).toBeDisabled()
    await sheet.getByRole("textbox", { name: "Name it" }).fill("Broken laptop")
    await sheet.getByRole("button", { name: "Make key" }).click()
    await expect(sheet.getByRole("alert")).toHaveText("Couldn't make the key. Try again.")
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await sheet.getByRole("button", { name: "Cancel" }).click()
    await expect(row(page, "Broken laptop")).toHaveCount(0)
  })

  test("this app's own key is tagged and offers no revoke", async ({ page }) => {
    await expect(row(page, "OpenRho desktop").getByText("This app")).toBeVisible()
    await expect(row(page, "OpenRho desktop").getByRole("button")).toHaveCount(0)
  })

  test("a revoke the cloud refuses says so; one it accepts leaves the list", async ({ page }) => {
    await row(page, "Old laptop").getByRole("button", { name: "Revoke" }).click()
    await row(page, "Old laptop").getByRole("button", { name: "Revoke key" }).click()
    await expect(page.getByText("Couldn't revoke the key.")).toBeVisible()
    await expect(row(page, "Old laptop")).toBeVisible()
    await row(page, "CI runner").getByRole("button", { name: "Revoke" }).click()
    await row(page, "CI runner").getByRole("button", { name: "Revoke key" }).click()
    await expect(row(page, "CI runner")).toHaveCount(0)
  })

  test("a key with no name shows as untitled; a revoke the cloud answers as not done says so", async ({ page }) => {
    const untitled = row(page, "Untitled key")
    await untitled.getByRole("button", { name: "Revoke" }).click()
    await untitled.getByRole("button", { name: "Cancel" }).click()
    await expect(untitled.getByRole("button", { name: "Revoke key" })).toHaveCount(0)
    await untitled.getByRole("button", { name: "Revoke" }).click()
    await untitled.getByRole("button", { name: "Revoke key" }).click()
    await expect(page.getByText("Couldn't revoke the key.")).toBeVisible()
    await expect(untitled).toBeVisible()
  })

  test("making a key when the account turns out signed out says so and shows no secret", async ({ page }) => {
    await page.getByRole("button", { name: /^New key/ }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Signed-out laptop")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(alert(page, "You are signed out. Sign in and try again.")).toBeVisible()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
  })

  test("the new key's card has the address to use it at; only Done closes it, and then the secret is gone", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /^New key/ }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    const card = page.getByRole("dialog", { name: "Your new key" })
    await expect(card).toContainText("https://api.rhobear.ai/v1")
    await page.keyboard.press("Escape")
    await expect(card).toBeVisible()
    await card.getByRole("button", { name: "Done" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await expect(row(page, "Studio PC")).toBeVisible()
  })

  test("copying the key says it copied, or that it couldn't", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await page.getByRole("button", { name: /^New key/ }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    await page.getByRole("button", { name: "Copy key" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Copied." })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("rho-lab-secret-shown-once")
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("denied"))
    })
    await page.getByRole("button", { name: "Copy key" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Couldn't copy. Try again." })).toBeVisible()
  })
})

test.describe("your account", () => {
  test("the credit left, and each key with when it was last used", async ({ mount, page }) => {
    await mount("app-openrho-panels--credit")
    await expect(page.locator(".or-body")).toContainText("$12.50")
    await expect(row(page, "CI runner")).toContainText("used")
    await expect(row(page, "Old laptop")).toContainText("never used")
  })

  test("a credit and a key list the cloud couldn't read say so, and each comes back on Try again", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--credit-cloud-down")
    const credit = alert(page, "Couldn't load your credit.")
    const keys = alert(page, "Couldn't load your keys.")
    await expect(credit).toBeVisible()
    await expect(keys).toBeVisible()
    await keys.getByRole("button", { name: "Try again" }).click()
    await expect(row(page, "CI runner")).toBeVisible()
    await credit.getByRole("button", { name: "Try again" }).click()
    await expect(credit).toHaveCount(0)
  })

  test("a new account has no keys yet, and can make one", async ({ mount, page }) => {
    await mount("app-openrho-panels--credit-new-account")
    await expect(page.getByRole("button", { name: /^New key/ })).toBeEnabled()
    await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0)
  })

  test("signed out it asks for the sign-in and shows no keys", async ({ mount, page }) => {
    await mount("app-openrho-panels--credit-signed-out")
    await expect(page.getByText("You are signed out")).toBeVisible()
    await expect(page.getByRole("button", { name: /^New key/ })).toHaveCount(0)
  })
})

test.describe("the marketplace", () => {
  // A page beside the chat is a native view above everything drawn in the window. It steps aside only for a surface
  // marked like this (runtime/plugin/embeds.tsx); without the mark it covered half of the Marketplace.
  test("the place is marked as lying over the chat, so a page open beside the chat steps aside", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--models")
    await expect(page.getByRole("region", { name: "Marketplace" })).toHaveAttribute("data-floating-overlay", "")
  })

  test("Search it all finds a product by a word on its own page", async ({ mount, page }) => {
    await mount("app-openrho-panels--signed-out-with-sidebar", { args: { panel: "front" } })
    // "screenshots" is in Vision's page line and not on its card.
    await page.getByRole("searchbox", { name: "Search it all" }).fill("screenshots")
    await expect(page.locator(".or-body").getByText("Vision", { exact: true }).first()).toBeVisible()
  })

  test("the live models with their prices, for everybody; a filter narrows them", async ({ mount, page }) => {
    await mount("app-openrho-panels--signed-out")
    const place = page.locator(".or-body")
    await expect(place).toContainText("$0.020 in, $0.040 out")
    await expect(place).toContainText("Standard voice")
    await expect(place).toContainText("for 1M characters")
    await page.getByRole("button", { name: "Reasoning", exact: true }).click()
    await expect(place).toContainText("GLM 5.3 Flash")
    await expect(place).not.toContainText("Gemma 3 4B")
  })

  test("a model's sheet dates the ranking and the session costs each from its own source", async ({ mount, page }) => {
    await mount("app-openrho-panels--models")
    await row(page, "GLM 5.3 Flash").first().getByRole("button").first().click()
    const dialog = page.getByRole("dialog")
    const spend = dialog.locator("section.or-grp").filter({ hasText: "What a chat usually costs" })
    const source = (date: string) => `Source: OpenRouter (openrouter.ai/rankings), as of ${date}.`

    await expect(spend).toBeVisible()
    await expect(spend.getByText(source(standings.paidAsOf))).toBeVisible()
    // Plain words: pressing them leads nowhere.
    await expect(dialog.getByRole("button", { name: /OpenRouter/ })).toHaveCount(0)

    // Two dates, two sources: each number keeps its own date, and the ranking's does not stand over the costs.
    if (standings.usedAsOf !== standings.paidAsOf) {
      await expect(dialog.getByText(source(standings.usedAsOf))).toBeVisible()
      await expect(spend.getByText(source(standings.usedAsOf))).toHaveCount(0)
    }
  })

  test("the Marketplace's tabs open its rooms, and a room opens from the job that holds it", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--signed-out-with-sidebar")
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByRole("button", { name: "Marketplace" })).toHaveAttribute("aria-current", "page")
    await page.locator(".or-body").getByRole("button", { name: "Business", exact: true }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel business")
    await page.locator(".or-body").getByRole("button", { name: "Files", exact: true }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel files")

    await mount("app-openrho-panels--business")
    await page.locator(".or-body").getByText("Servers", { exact: true }).first().click()
    await expect(page.getByTestId("ran")).toHaveText("panel servers")
  })

  test("a rented server with its state, over what can be rented", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers")
    await expect(row(page, "Cx22")).toContainText("Since Nov 2")
    await expect(row(page, "Cx22")).toContainText("On")
    await expect(page.getByText("3 of 3")).toBeVisible()
  })

  test("servers the cloud couldn't list say so, and come back on Try again", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers-cloud-down")
    const failed = alert(page, "Couldn't load your servers.")
    await failed.getByRole("button", { name: "Try again" }).click()
    await expect(row(page, "Cx22")).toBeVisible()
  })

  test("a server sold out has no Buy; one on sale opens its own page", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers-signed-out")
    await expect(page.getByRole("button", { name: /Buy/ })).toHaveCount(2)
    await expect(page.getByText("Sold out")).toHaveCount(1)
  })

  test("Make pictures holds Imagine", async ({ mount, page }) => {
    await mount("app-openrho-panels--pictures")
    await expect(page.locator(".or-body").getByText("Imagine", { exact: true }).first()).toBeVisible()
  })

  test("Search the web holds Search", async ({ mount, page }) => {
    await mount("app-openrho-panels--search")
    await expect(page.locator(".or-body").getByText("Search", { exact: true }).first()).toBeVisible()
  })

  test("a card found by search shows its whole price", async ({ mount, page }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mount("app-openrho-panels--signed-out-with-sidebar", { args: { panel: "front" } })
    await page.getByRole("searchbox").fill("DriveRho")
    const price = page
      .locator(".or-market-front-card .or-num")
      .filter({ hasText: "Free. Pro: $20 once, or $5 a month" })
    await expect(price).toHaveCount(1)
    const cut = await price.evaluate((element) => {
      const card = element.closest(".or-market-card")!.getBoundingClientRect()
      const own = element.getBoundingClientRect()

      return { wide: element.scrollWidth > element.clientWidth, below: own.bottom > card.bottom }
    })
    expect(cut).toEqual({ wide: false, below: false })
    await page.screenshot({ path: info.outputPath("price.png") })
  })

  test("Work with my files holds DriveRho, GitHub and Memory", async ({ mount, page }) => {
    await mount("app-openrho-panels--files")
    const place = page.locator(".or-body")

    for (const name of ["DriveRho", "GitHub", "Memory"])
      await expect(place.getByText(name, { exact: true }).first()).toBeVisible()
  })

  test("Run my business holds Gmail", async ({ mount, page }) => {
    await mount("app-openrho-panels--business")
    await expect(page.locator(".or-body").getByText("Gmail", { exact: true }).first()).toBeVisible()
  })

  test("Connectors keeps the apps of others and the catalogue's search, each with a button", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--mcp-plan")
    const place = page.locator(".or-body")
    await expect(place.getByRole("button", { name: "Find another app" })).toBeVisible()
    await expect(place.getByRole("button", { name: "Or use Zapier" })).toBeVisible()
    await page.getByRole("searchbox", { name: "Search the connectors" }).fill("memory")
    await expect(place.getByRole("button", { name: "Add Memory?" })).toBeVisible()
  })
})

test.describe("agents, machines and keys", () => {
  test("Chat with Rho starts a chat and leaves the place", async ({ mount, page }) => {
    await mount("app-openrho-panels--agents")
    await page.getByRole("button", { name: "Chat with Rho" }).click()
    await expect(page.getByRole("region", { name: "Agents" })).toHaveCount(0)
  })

  test("machines list this computer as connected, and what a phone may do", async ({ mount, page }) => {
    await mount("app-openrho-panels--machines")
    await expect(row(page, "0 chats")).toContainText("This computer")
    await expect(row(page, "Phone access")).toContainText("Turned off")
  })

  test("API keys works signed out: a pasted key that works leaves the box empty and says nothing bad", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--your-keys")
    await expect(page.getByRole("heading", { name: "API keys" })).toBeVisible()
    await page.getByLabel("Paste an API key").fill("sk-proj-lab-works")
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.getByLabel("Paste an API key")).toHaveValue("", { timeout: 20_000 })
    await expect(page.getByRole("alert")).toHaveCount(0)
  })

  test("a provider that refuses says why", async ({ mount, page }) => {
    await mount("app-openrho-panels--your-keys")
    await page.getByLabel("Paste an API key").fill("sk-proj-lab-empty")
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.getByRole("alert")).toContainText("no credit")
  })

  test("balances sit beside keys and Check again reads the provider page", async ({ mount, page }) => {
    await mount("app-openrho-panels--keys-and-balances")
    await expect(page.getByText("Left in your accounts: $41.30 in 3 of 8", { exact: true })).toBeVisible()
    await expect(row(page, "OpenRouter")).toContainText("$0.75 left on this key")
    // Its key stands in the environment and a settings file names it too: what the total counts, its row shows.
    await expect(row(page, "DeepSeek")).toContainText("$28.80 left")
    await expect(row(page, "DeepInfra")).toContainText("$3.10 used this month")
    await expect(row(page, "Groq")).toContainText("Does not say")
    await expect(row(page, "Mistral")).toContainText("Key refused")
    await expect(row(page, "Google")).toContainText("Can't read it")
    await expect(row(page, "Claude")).toContainText("No credit left")
    // Nothing here leads to another company: the words stand without a way out.
    await expect(row(page, "Groq").locator(".or-key-balance").getByRole("button")).toHaveCount(0)

    await row(page, "OpenRouter").locator(".or-open").click()
    await expect(page.getByRole("heading", { name: "OpenRouter" })).toBeVisible()
    await expect(page.locator(".rb-kv").filter({ hasText: "Left on this key" })).toContainText("$0.75")
    await expect(page.locator(".rb-kv").filter({ hasText: "Used this month" })).toContainText("$3.10")
    await page.getByRole("button", { name: "Check again" }).click()
    await expect(page.getByText(/^Read (now|this minute)$/)).toBeVisible()
    await expect(page.getByRole("button", { name: "Look there" })).toHaveCount(0)
  })

  test("on a phone a balance leaves the provider's name its room", async ({ mount, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mount("app-openrho-panels--keys-and-balances")
    const name = (await row(page, "Groq").locator("b").boundingBox())!
    const balance = (await row(page, "Groq").locator(".or-key-balance").boundingBox())!
    expect(name.width).toBeGreaterThan(100)
    expect(balance.y).toBeGreaterThan(name.y + name.height)
  })

  test("one key for all: nothing goes out before the button, a refused key is named, and one comes out again", async ({
    mount,
    page,
  }) => {
    const sent = () => page.evaluate("window.openrhoOneKey")
    await mount("app-openrho-panels--keys-and-balances")
    await row(page, "One key for all of them").locator(".or-open").click()
    await expect(page.getByText("RHOBEAR takes nothing for the first 10,000 calls a month, then $0.50")).toBeVisible()
    await expect(row(page, "OpenAI")).toContainText("No key on this computer yet")
    await expect(page.getByText(/^Not possible yet: .*DeepInfra/)).toBeVisible()
    await page.getByRole("switch", { name: "Claude" }).click()
    expect(await sent()).toBeUndefined()

    await page.getByRole("button", { name: "Agree and put 2 keys in" }).click()
    await expect(row(page, "OpenRouter")).toContainText("In your account, ends in 4f2a")
    await expect(row(page, "Groq")).toContainText("Groq refused this key, so it did not go in")
    expect(await sent()).toEqual(["POST openrouter", "POST groq"])
    await expect(row(page, "Now make the key")).toContainText("reaches 1 provider of yours")

    await page.getByRole("button", { name: "Take OpenRouter out" }).click()
    await expect(row(page, "OpenRouter")).toContainText("On this computer")
    await expect(row(page, "Now make the key")).toHaveCount(0)
  })

  test("one key for all: after another account signed in, the sentence above the button names that one", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--keys-and-balances")
    await row(page, "One key for all of them").locator(".or-open").click()
    await expect(page.getByText("alex@example.test")).toBeVisible()

    await page.evaluate(() => Object.assign(window, { openrhoOneKeyAccount: "other@example.test" }))
    await page.getByRole("button", { name: /^Agree and put/ }).click()
    await expect(page.getByText("other@example.test")).toBeVisible()
    await expect(page.getByText("alex@example.test")).toHaveCount(0)
  })

  test("one key for all: an account that can't be read says so", async ({ mount, page }) => {
    await mount("app-openrho-panels--keys-balances-down")
    await row(page, "One key for all of them").locator(".or-open").click()
    await expect(page.getByRole("alert")).toContainText("Your account can't be read right now.")
  })

  test("a read that fails says so on each key, and the page stands", async ({ mount, page }) => {
    await mount("app-openrho-panels--keys-balances-down")
    await expect(row(page, "Groq")).toContainText("Can't read it")
    await expect(row(page, "OpenRouter")).toContainText("Can't read it")
    await expect(page.getByText(/^Left in your accounts/)).toHaveCount(0)
  })

  test("a provider that refused for credit has nothing left, and the total counts it as empty", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--keys-refused-with-money")
    // The maker still names $28.80 in the balance read; its last answer refused for credit, so none of it is usable.
    await expect(row(page, "DeepSeek")).toContainText("No credit left")
    await expect(row(page, "DeepSeek")).not.toContainText("$28.80 left")
    await expect(page.getByText(/^Left in your accounts: /)).toContainText("$12.50")

    await row(page, "DeepSeek").locator(".or-open").click()
    await expect(page.getByRole("heading", { name: "DeepSeek" })).toBeVisible()
    await expect(page.locator(".rb-kv").filter({ hasText: "Left" })).toContainText("$0.00")
  })

  test("on a plan with an empty wallet the RHOBEAR row tells the plan's credits, not that there is no credit", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--keys-on-plan")
    await expect(row(page, "RHOBEAR").first()).toContainText("3,000 plan credits left")
    await expect(row(page, "RHOBEAR").first()).not.toContainText("No credit left")
  })

  test("a key without credit: nothing is left, and what was used is not told", async ({ mount, page }) => {
    await mount("app-openrho-panels--keys-and-balances")
    await row(page, "Claude").locator(".or-open").click()
    await expect(page.locator(".rb-kv").filter({ hasText: "Left" })).toContainText("$0.00")
    await expect(page.locator(".rb-kv").filter({ hasText: "Used" })).toContainText("Does not say")
  })
})

test("signed out, the side bar's foot has Sign in and Settings", async ({ mount, page }) => {
  await mount("app-openrho-panels--signed-out-with-sidebar")
  const side = page.locator('[data-component="openrho-sidebar"]')
  await expect(side.getByRole("button", { name: "Sign in" })).toBeVisible()
  await side.getByRole("button", { name: "Settings" }).click()
  await expect(page.getByTestId("ran")).toHaveText("settings.open")
})

test.describe("background jobs", () => {
  test.beforeEach(async ({ mount, page }) => {
    const now = Date.now()

    const jobs = [
      {
        kind: "shell",
        id: "job_reachable",
        sessionID: "ses_lab",
        status: "running",
        title: "Keep the computer reachable until midnight and say if it closes",
        time: { started: now - 4 * 60 * 60_000 - 13 * 60_000 },
        shellID: "shell_reachable",
        command: "rho remote watch --until midnight",
      },
      {
        kind: "subagent",
        id: "job_review",
        sessionID: "ses_lab",
        status: "running",
        time: { started: now - 8 * 60_000 },
        childSessionID: "ses_child",
        agent: "explore",
        description: "Check the release notes for breaking changes",
      },
      {
        kind: "shell",
        id: "job_build",
        sessionID: "ses_lab",
        status: "completed",
        time: { started: now - 50 * 60_000, completed: now - 49 * 60_000 },
        shellID: "shell_build",
        command: "bun test",
        output: "All 24 checks passed.",
      },
    ]

    await page.addInitScript((initial) => {
      // SAFETY: this lab page deliberately exposes the component-test fixture on window.
      const lab = window as Window & {
        openrhoJobs?: typeof initial
        openrhoJobCancel?: (id: string) => void
        openrhoJobOutput?: string
      }

      lab.openrhoJobs = initial
      lab.openrhoJobOutput = "Still reachable.\nLast check: just now."
      lab.openrhoJobCancel = (id) => {
        const job = lab.openrhoJobs?.find((item) => item.id === id)

        if (!job) return
        job.status = "cancelled"
        job.time = { ...job.time, completed: Date.now() }
      }
    }, jobs)
    await mount("app-openrho-panels--running")
  })

  test("lists running work and today's results, opens output, and stops a command", async ({ page }) => {
    const panel = page.locator('[data-component="openrho-panel"]')
    await expect(panel.getByText("Keep the computer reachable until midnight and say if it closes")).toBeVisible()
    await expect(panel.getByText("rho remote watch --until midnight")).toBeVisible()
    await expect(panel.getByText("All 24 checks passed.")).toHaveCount(0)

    await panel.getByRole("button", { name: /Keep the computer reachable/ }).click()
    await expect(panel.getByText("Still reachable.")).toBeVisible()
    await expect(panel.getByRole("button", { name: "Copy", exact: true })).toBeVisible()
    await panel
      .getByRole("button", { name: /Running/ })
      .first()
      .click()

    const running = panel.locator(".rb-li").filter({ hasText: "Keep the computer reachable" })
    await running.getByRole("button", { name: "Stop", exact: true }).click()
    await expect(panel.locator(".rb-li").filter({ hasText: "Keep the computer reachable" })).toContainText("Stopped")
  })

  test("asks once before stopping a helper whose chat is waiting", async ({ page }) => {
    const panel = page.locator('[data-component="openrho-panel"]')
    const helper = panel.locator(".rb-li").filter({ hasText: "Check the release notes" })
    await helper.getByRole("button", { name: "Stop", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Stop this helper?" })).toBeVisible()
    await page.getByRole("button", { name: "Let it work" }).click()
    await expect(helper).toContainText("Helper")
  })
})

test("a timer made in chat shows its schedule and controls a real automation", async ({ mount, page }) => {
  await mount("app-openrho-panels--timer-card")

  const card = page.locator('[data-component="openrho-timer-card"]')
  await expect(card).toContainText("Automation made")
  await expect(card).toContainText("Morning mail")
  await expect(card).toContainText("Mail-reader")
  await expect(card).toContainText("rho/fast#low")
  await expect(card).toContainText("Every day at 7 AM")
  await expect(card).toContainText("This computer")

  await card.getByRole("button", { name: "Run now", exact: true }).click()
  await expect(card.getByRole("button", { name: "Run now", exact: true })).toBeEnabled()
  await expect(card.getByRole("alert")).toHaveCount(0)
  await card.getByRole("button", { name: "Stop", exact: true }).click()
  await expect(card.getByRole("button", { name: "Resume", exact: true })).toBeVisible()
})

test("a waiting timer counts down and opens its next three times and last result", async ({ mount, page }) => {
  const now = Date.now()
  await page.addInitScript((at) => {
    Object.assign(window, {
      openrhoAutomations: [
        {
          id: "aut_build",
          name: "Check the release build",
          projectID: "prj_openrho",
          sessionID: "ses_lab",
          directory: "/Users/alex/work/openrho",
          trigger: { type: "every", every: "30 minutes", tz: "America/Phoenix" },
          tz: "America/Phoenix",
          action: { type: "prompt", prompt: "Check the release build", to: { session: "ses_lab" } },
          status: "active",
          nextDueAt: at + 24_000,
          runCount: 2,
          lastRunAt: at - 60_000,
          lastOutcome: "fired",
          lastOutput: "Last check: all green.",
          time: { created: at - 3_600_000, updated: at - 60_000 },
        },
      ],
    })
  }, now)
  await mount("app-openrho-panels--automations")
  const panel = page.locator('[data-component="openrho-panel"]')

  await expect(panel.getByText(/^In 0:/)).toBeVisible()
  await panel.getByRole("button", { name: /Check the release build/ }).click()
  await expect(panel.getByText("Next three times")).toBeVisible()
  await expect(panel.getByText("Last check: all green.")).toBeVisible()
  // Its two runs came before costs were kept: the total says so rather than counting them as spending nothing.
  await expect(panel.getByText("Not kept for runs before this version", { exact: true })).toBeVisible()
})
