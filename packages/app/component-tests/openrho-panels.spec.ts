import { expect, test } from "../../lab/playwright/test"
import type { Page } from "@playwright/test"

const row = (page: Page, label: string) => page.locator(".openrho-panel-row").filter({ hasText: label })

const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text })

const kv = (page: Page, label: string) => page.locator(".rb-kv").filter({ hasText: label })

// A notice that is replaced leaves with an animation, so its button stays a moment: click once only the live one is left.
const revokeAgain = async (page: Page) => {
  const button = page.getByRole("button", { name: "Revoke again" })

  await expect(button).toHaveCount(1)
  await button.click()
}

// SAFETY: the lab's platform sets `openrhoOpened` to the last page the app opened outside itself.
const opened = (page: Page) => page.evaluate(() => (window as Window & { openrhoOpened?: string }).openrhoOpened)

const rhobearKeys = (page: Page) => page.getByRole("button", { name: "RHOBEAR keys", exact: true }).click()

const reopen = async (page: Page) => {
  await page.getByRole("button", { name: "Open it again" }).click()
  await rhobearKeys(page)
}

test.describe("API keys", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-panels--api-keys")
    await rhobearKeys(page)
    await expect(row(page, "CI runner")).toBeVisible()
  })

  test("a new key's secret shows once, with the key in the list", async ({ page }) => {
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    await expect(row(page, "Studio PC")).toBeVisible()
  })

  test("a new key's secret stays while you look at another tab, until the panel closes", async ({ page }) => {
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    const tabs = page.getByRole("navigation", { name: "RHOBEAR API" })
    await tabs.getByRole("button", { name: "Usage" }).click()
    await tabs.getByRole("button", { name: "RHOBEAR keys" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    await page.getByRole("button", { name: "Back to chat" }).click()
    await expect(page.getByRole("region", { name: "Marketplace" })).toHaveCount(0)
    await reopen(page)
    await expect(row(page, "Studio PC")).toBeVisible()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
  })

  // Every state a key made here can be in, and the test that holds it (the whole map):
  //   made, Keys tab open .......................... shown: "a new key's secret shows once"
  //   made, another tab open, back to Keys ......... shown: "...shows its secret when you come back"
  //   shown, then Done or the panel closes ......... kept, secret forgotten: "...until the panel closes", "Done hides"
  //   not made (refused, signed out) ............... no key: "the cloud refuses to make", "turns out signed out"
  //   made after the panel closed .................. unseen, revoked: "...after the panel closed is revoked"
  //   made on another tab, closed before seen ...... unseen, revoked: "...closes before you see it"
  //   unseen, revoke fails, its account lists it ... kept, notice: "...whose revoke fails (unreachable|signed-out|refused)"
  //   unseen, revoke fails, list can't be read ..... kept: "...the list can't be read"
  //   unseen, revoke fails, list incomplete ........ kept: "...a list that is not the whole account"
  //   unseen, revoked but the answer lost .......... gone: "...whose answer was lost"
  //   unseen, revoked by hand since ................ gone on Revoke again: "...revoked by hand"
  //   unseen, other account signed in at retry ..... kept, sign back in: "...until its own account is signed in again"
  //   unseen, account switched after the revoke ... kept, sign back in: "...switches between the revoke and the list"
  //   unseen, account switched before the cloud made it: kept, sign back in: "...switches while the key is being made"
  //   two unseen keys with one name ................ both kept, both end: "two unseen keys with the same name"
  //   gone ......................................... the panel's list and the sidebar's count drop it

  // The lab's cloud makes "Slow laptop" only when the test says so.
  const makeSlowKey = async (page: Page) => {
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Slow laptop")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByRole("button", { name: "Make key" })).toBeDisabled()
  }

  const cloudMakesKey = (page: Page) =>
    page.evaluate(() =>
      // SAFETY: the lab's cloud sets `openrhoMakeKey` while it holds a "Slow laptop" key; until then this does nothing.
      (window as Window & { openrhoMakeKey?: () => void }).openrhoMakeKey?.(),
    )

  test("a key the cloud makes while you look at another tab shows its secret when you come back", async ({ page }) => {
    await makeSlowKey(page)
    const tabs = page.getByRole("navigation", { name: "RHOBEAR API" })
    await tabs.getByRole("button", { name: "Usage" }).click()
    await cloudMakesKey(page)
    await tabs.getByRole("button", { name: "RHOBEAR keys" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    await expect(row(page, "Slow laptop")).toBeVisible()
  })

  test("a key the cloud makes after the panel closed is revoked, since nobody saw its secret", async ({ page }) => {
    await makeSlowKey(page)
    await page.getByRole("button", { name: "Back to chat" }).click()
    await cloudMakesKey(page)
    await reopen(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await expect(row(page, "Slow laptop")).toHaveCount(0)
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
  })

  test("a key the cloud makes while you look at another tab is revoked if the panel closes before you see it", async ({
    page,
  }) => {
    await makeSlowKey(page)
    const tabs = page.getByRole("navigation", { name: "RHOBEAR API" })
    await tabs.getByRole("button", { name: "Usage" }).click()
    await cloudMakesKey(page)
    await expect(page.getByText("Slow laptop")).toBeVisible()
    await page.getByRole("button", { name: "Back to chat" }).click()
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

  test("no second key can be made while one is being made or its secret is on screen", async ({ page }) => {
    await makeSlowKey(page)
    await expect(page.getByRole("textbox", { name: "Name it" })).toBeDisabled()
    await cloudMakesKey(page)
    await expect(page.getByText("rho-lab-secret-shown-once")).toBeVisible()
    await expect(page.getByRole("button", { name: "+ New key" })).toBeDisabled()
    await page.getByRole("button", { name: "Done" }).click()
    await expect(page.getByRole("button", { name: "+ New key" })).toBeEnabled()
  })

  test("a key the cloud refuses to make says so, shows no secret, and leaves the list as it was", async ({ page }) => {
    const rows = page.locator(".openrho-panel-row")
    const before = await rows.count()

    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Broken laptop")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(page.getByText("Couldn't make the key. Try again.")).toBeVisible()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await expect(row(page, "Broken laptop")).toHaveCount(0)
    await expect(rows).toHaveCount(before)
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

  test("a key can't be made without a name, and Cancel puts the New key button back", async ({ page }) => {
    await page.getByRole("button", { name: "+ New key" }).click()
    const make = page.getByRole("button", { name: "Make key" })
    await expect(make).toBeDisabled()
    await page.getByRole("textbox", { name: "Name it" }).fill("   ")
    await expect(make).toBeDisabled()
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page.getByRole("button", { name: "+ New key" })).toBeVisible()
    await expect(page.getByText("4 of 10 keys", { exact: false })).toBeVisible()
  })

  test("making a key when the account turns out signed out says so and shows no secret", async ({ page }) => {
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Signed-out laptop")
    await page.getByRole("button", { name: "Make key" }).click()
    await expect(alert(page, "You are signed out. Sign in and try again.")).toBeVisible()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
  })

  test("the new key's card: its first call names the catalog's first model; Done hides the secret", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    const card = page.getByRole("region", { name: "Your new key" })
    await expect(card.locator(".openrho-curl")).toContainText("https://api.rhobear.ai/v1/chat/completions")
    await expect(card.locator(".openrho-curl")).toContainText('"model": "deepseek-v4.1-flash"')
    await card.getByRole("button", { name: "Done" }).click()
    await expect(page.getByText("rho-lab-secret-shown-once")).toHaveCount(0)
    await expect(row(page, "Studio PC")).toBeVisible()
  })

  test("copying the key says it copied, or that it couldn't", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await page.getByRole("button", { name: "+ New key" }).click()
    await page.getByRole("textbox", { name: "Name it" }).fill("Studio PC")
    await page.getByRole("button", { name: "Make key" }).click()
    await page.getByRole("button", { name: "Copy key" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Copied." })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("rho-lab-secret-shown-once")
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("denied"))
    })
    await page.getByRole("button", { name: "Copy URL" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Couldn't copy. Try again." })).toBeVisible()
  })
})

test.describe("API usage", () => {
  test("the credit left, the keys of the limit, and when each key was last used", async ({ mount, page }) => {
    await mount("app-openrho-panels--api-keys")
    await rhobearKeys(page)
    await expect(row(page, "CI runner")).toBeVisible()
    await page.locator(".openrho-panel-actions").getByRole("button", { name: "Usage", exact: true }).click()
    await expect(kv(page, "Credit left")).toContainText("$12.50")
    await expect(kv(page, "Keys")).toContainText("4 of 10")
    await expect(row(page, "CI runner")).toContainText("Dec 10")
    await expect(row(page, "Old laptop")).toContainText("Never")
    await expect(row(page, "Untitled key")).toContainText("Never")
  })

  test("a credit and a key list the cloud couldn't read say so, and each comes back on Try again", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--api-cloud-down")
    await rhobearKeys(page)
    const credit = alert(page, "Couldn't load your credit.")
    await expect(credit).toBeVisible()
    await expect(page.locator(".openrho-panel-group strong.rb-big")).toHaveCount(0)
    const keys = alert(page, "Couldn't load your keys.")
    await expect(keys).toBeVisible()
    await page.getByRole("navigation", { name: "RHOBEAR API" }).getByRole("button", { name: "Usage" }).click()
    await expect(keys).toBeVisible()
    await keys.getByRole("button", { name: "Try again" }).click()
    await expect(kv(page, "Credit left")).toHaveCount(0)
    await expect(kv(page, "Keys")).toContainText("4 of 10")
    await credit.getByRole("button", { name: "Try again" }).click()
    await expect(credit).toHaveCount(0)
    await expect(page.locator(".openrho-panel-group strong.rb-big")).toHaveText("$12.50")
    await expect(kv(page, "Credit left")).toContainText("$12.50")
  })

  test("a new account: no keys yet", async ({ mount, page }) => {
    await mount("app-openrho-panels--api-new-account")
    await rhobearKeys(page)
    await expect(page.getByText("No keys yet. Make one to call the API from your own code.")).toBeVisible()
    await expect(page.getByText("0 of 10 keys", { exact: false })).toBeVisible()
  })
})

test.describe("API models", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-panels--api-keys")
  })

  test("the catalog's models with their prices; the filters count and narrow them", async ({ page }) => {
    // A text-only model sits in the list, so a filter reading a field the model lacks would break it.
    await expect(row(page, "DeepSeek V4.1 Flash")).toContainText("$0.24 · $0.72")
    await expect(page.getByRole("button", { name: "All 4" })).toBeVisible()
    await page.getByRole("button", { name: "Sees pictures 1" }).click()
    await expect(page.locator(".openrho-panel-row")).toHaveCount(1)
    await expect(row(page, "Qwen3 VL 30B")).toBeVisible()
    // The catalog says only whether a model sees pictures, so that is the one filter besides All.
    await expect(page.getByRole("button", { name: /^Speech/ })).toHaveCount(0)
    await page.getByRole("button", { name: "All 4" }).click()
    await page.getByRole("searchbox", { name: "Find a model" }).fill("qwen")
    await expect(page.locator(".openrho-panel-row")).toHaveCount(1)
  })

  test("a model the catalog gives no price is never shown as free", async ({ page }) => {
    await expect(row(page, "Embed v2")).toContainText("No price listed")
    await expect(row(page, "Embed v2")).not.toContainText("$0.00")
  })

  test("a model opens to its prices and id", async ({ page }) => {
    await row(page, "DeepSeek V4.1 Flash").click()
    await expect(page.locator(".openrho-prices")).toContainText("Input$0.24")
    await expect(page.locator(".openrho-prices")).toContainText("Output$0.72")
    await expect(page.getByText("deepseek-v4.1-flash", { exact: true })).toBeVisible()
  })

  test("a model's details say Yes or No to pictures in and tools", async ({ page }) => {
    await row(page, "DeepSeek V4.1 Flash").click()
    await expect(kv(page, "Pictures in")).toContainText("No")
    await expect(kv(page, "Tools")).toContainText("Yes")
    await page.getByRole("button", { name: "‹ Models" }).click()
    await row(page, "Embed v2").click()
    await expect(kv(page, "Tools")).toContainText("No")
    await page.getByRole("button", { name: "‹ Models" }).click()
    await row(page, "Qwen3 VL 30B").click()
    await expect(kv(page, "Pictures in")).toContainText("Yes")
  })

  test("a search nothing matches says so", async ({ page }) => {
    await page.getByRole("searchbox", { name: "Find a model" }).fill("no such model")
    await expect(page.getByText("No models match.")).toBeVisible()
    await expect(page.locator(".openrho-panel-row")).toHaveCount(0)
  })
})

test.describe("signed out", () => {
  test("the API panel shows $0.00, amounts that open the buy page, and every model with its price", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--signed-out")
    await expect(page.locator(".openrho-panel-group strong.rb-big")).toHaveText("$0.00")
    await page.getByRole("button", { name: "Add $15 credit" }).click()
    expect(await opened(page)).toBe("https://api.rhobear.ai/buy/api?amount=15")
    await page.getByRole("button", { name: "Other" }).click()
    expect(await opened(page)).toBe("https://api.rhobear.ai/buy/api")
    await page.getByRole("button", { name: "See models" }).click()
    await expect(row(page, "Gemma 3 4B")).toContainText("$0.02 · $0.04")
    await expect(row(page, "Standard voice")).toContainText("$12.00")
    await expect(row(page, "Standard voice")).toContainText("per 1M characters")
    await expect(page.getByText("Unavailable")).toHaveCount(0)
    await row(page, "Gemma 3 4B").click()
    expect(await opened(page)).toBe("https://api.rhobear.ai/buy/api/models/google/gemma-3-4b-it")
  })

  test("a model list that can't be read says so, with Try again and the web page", async ({ mount, page }) => {
    await mount("app-openrho-panels--signed-out")
    await page.evaluate(() => Object.assign(window, { openrhoCloudDown: true }))
    await page.getByRole("button", { name: "See models" }).click()
    const failed = alert(page, "Couldn't load the models.")
    await expect(failed).toBeVisible()
    await expect(page.getByRole("button", { name: "See them on rhobear.ai" })).toBeVisible()
    await page.evaluate(() => Object.assign(window, { openrhoCloudDown: false }))
    await failed.getByRole("button", { name: "Try again" }).click()
    await expect(row(page, "GLM 5.3 Flash")).toBeVisible()
  })

  test("Servers lists what can be rented, cheapest first, each with its price and Buy", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers-signed-out")
    await expect(page.locator(".openrho-panel-row")).toHaveCount(2)
    await expect(page.locator(".openrho-panel-row").first()).toContainText("$9.00")
    await page.getByRole("button", { name: "Buy the server at $9.00 a month" }).click()
    expect(await opened(page)).toBe("https://api.rhobear.ai/buy/servers?server=small")
  })

  for (const story of ["signed-out", "servers-signed-out", "mcp-signed-out"])
    test(`${story}: Sign in opens RHOBEAR's sign-in over the panel, which is still there after it closes`, async ({
      mount,
      page,
    }) => {
      await mount(`app-openrho-panels--${story}`)
      await page.locator('[data-component="openrho-signed-out"]').getByRole("button", { name: "Sign in" }).click()
      await expect(page.getByRole("dialog")).toContainText("RHOBEAR")
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await expect(page.locator('[data-component="openrho-signed-out"]')).toBeVisible()
    })

  test("the side bar always has Sign in and Settings at its foot", async ({ mount, page }) => {
    await mount("app-openrho-panels--signed-out-with-sidebar")
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByRole("button", { name: "Sign in" })).toBeVisible()
    await side.getByRole("button", { name: "Settings" }).click()
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
  })
})

test.describe("MCPs", () => {
  test("with a plan: the calls used of the plan, and the account's calls by product", async ({ mount, page }) => {
    await mount("app-openrho-panels--mcp-plan")
    await expect(page.getByText("Builder pack")).toBeVisible()
    await expect(page.getByText("of 1,000 calls this month")).toBeVisible()
    const imagine = row(page, "Imagine")
    await expect(imagine).toContainText("2 tools used")
    await expect(imagine).toContainText("250 calls")
    await expect(row(page, "Search")).toContainText("uses credit")
    // A product used both ways shows what each way paid for.
    const forge = row(page, "ShapeRho")
    await expect(forge).toHaveCount(2)
    await expect(forge.filter({ hasText: "on your plan" })).toContainText("23 calls")
    await expect(forge.filter({ hasText: "uses credit" })).toContainText("1 call")
    await expect(page.getByText("No MCP plan on this account")).toHaveCount(0)
  })

  test("this computer's MCP servers turn on and off; one that fails to start says so", async ({ mount, page }) => {
    await mount("app-openrho-panels--mcp-plan")
    await expect(row(page, "github")).toContainText("Turn off")
    await row(page, "figma").getByRole("button", { name: "Turn on" }).click()
    await expect(row(page, "figma").getByRole("button", { name: "Turn off" })).toBeVisible()
    await row(page, "github").getByRole("button", { name: "Turn off" }).click()
    await expect(row(page, "github").getByRole("button", { name: "Turn on" })).toBeVisible()
    await row(page, "broken-db").getByRole("button", { name: "Turn on" }).click()
    await expect(page.getByText("Couldn't change the MCP server.")).toBeVisible()
    await expect(row(page, "broken-db").getByRole("button", { name: "Turn on" })).toBeVisible()
  })

  test("without a plan: the no-plan card, and no calls yet", async ({ mount, page }) => {
    await mount("app-openrho-panels--mcp-no-plan")
    await expect(page.getByText("No MCP plan on this account")).toBeVisible()
    await expect(page.getByText("No MCP calls yet this month.")).toBeVisible()
    await expect(page.getByText("No MCP servers set up on this computer.")).toBeVisible()
  })

  test("a plan whose calls are used up: the out card, when it ends, and a full amber meter", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--mcp-spent")
    const out = page.locator('[data-component="openrho-mcp-out"]')
    await expect(out).toContainText("No MCP calls available")
    await expect(out).toContainText("Try one of our plans.")
    await expect(page.getByText("ends Dec 31")).toBeVisible()
    const meter = page.getByRole("progressbar")
    await expect(meter).toHaveAttribute("aria-valuenow", "100")
    await expect(meter).toHaveClass(/rb-amber/)
  })

  test("a plan and an MCP list the cloud couldn't read say so, and come back on Try again", async ({ mount, page }) => {
    await mount("app-openrho-panels--mcp-cloud-down")
    const plan = alert(page, "Couldn't read your MCP plan.")
    const local = alert(page, "Couldn't load this computer's MCP servers.")
    await expect(plan).toBeVisible()
    await expect(local).toBeVisible()
    await plan.getByRole("button", { name: "Try again" }).click()
    await expect(page.getByText("Builder pack")).toBeVisible()
    await local.getByRole("button", { name: "Try again" }).click()
    await expect(local).toHaveCount(0)
    await expect(row(page, "github")).toBeVisible()
    await page.getByRole("button", { name: "Refresh" }).click()
    await expect(row(page, "github")).toBeVisible()
  })
})

test.describe("servers", () => {
  test("a rented server, with its state", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers")
    await expect(row(page, "Cx22")).toContainText("Since Nov 2")
    await expect(row(page, "Cx22")).toContainText("On")
  })

  test("none yet: the empty state", async ({ mount, page }) => {
    await mount("app-openrho-panels--no-servers")
    await expect(page.getByText("You don't have any servers yet")).toBeVisible()
  })

  test("servers the cloud couldn't list say so, and come back on Try again", async ({ mount, page }) => {
    await mount("app-openrho-panels--servers-cloud-down")
    const failed = alert(page, "Couldn't load your servers.")
    await failed.getByRole("button", { name: "Try again" }).click()
    await expect(row(page, "Cx22")).toBeVisible()
  })
})

test.describe("agents and machines", () => {
  test("an agent opens to its details; New chat there starts one", async ({ mount, page }) => {
    await mount("app-openrho-panels--agents")
    await page.getByRole("button", { name: /rho on This computer/ }).click()
    await page.getByRole("button", { name: "New chat" }).click()
    await expect(page.getByTestId("ran")).toHaveText("tab.new")
  })

  test("Run one on a server goes to the Servers panel", async ({ mount, page }) => {
    await mount("app-openrho-panels--agents")
    await page.getByRole("button", { name: /Run one on a server/ }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel servers")
  })

  test("machines list this computer as connected", async ({ mount, page }) => {
    await mount("app-openrho-panels--machines")
    await expect(page.getByText("Your machines · 1 connected")).toBeVisible()
    await expect(page.getByRole("button", { name: "Details for This computer" })).toContainText("Connected")
  })

  test("a machine opens to its details with no New chat; Settings asks for settings; back returns", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--machines")
    await page.getByRole("button", { name: "Refresh" }).click()
    await expect(page.getByText("Couldn't check your machines.")).toHaveCount(0)
    await page.getByRole("button", { name: "Details for This computer" }).click()
    await expect(page.getByRole("heading", { name: "This computer", level: 2 })).toBeVisible()
    await expect(page.getByRole("button", { name: "New chat" })).toHaveCount(0)
    await page.getByRole("button", { name: "Settings" }).click()
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
    await page.getByRole("button", { name: "‹ Machines" }).click()
    await expect(page.getByText("Your machines · 1 connected")).toBeVisible()
  })
})

test.describe("the marketplace and the person's own keys", () => {
  test("Models, Connectors and Servers are one place, and moving between them stays in it", async ({ mount, page }) => {
    await mount("app-openrho-panels--signed-out-with-sidebar")
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByRole("button", { name: /^Marketplace/ })).toHaveAttribute("aria-current", "page")
    await expect(side.getByRole("button", { name: /^API$/ })).toHaveCount(0)
    const tabs = page.getByRole("navigation", { name: "Marketplace" })
    await tabs.getByRole("button", { name: "Servers" }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel servers")
  })

  test("API keys works signed out: paste a key, see it listed, and see how to run a model here", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-panels--your-keys")
    await expect(page.getByRole("heading", { name: "API keys" })).toBeVisible()
    await page.getByLabel("Paste an API key").fill("gsk_lab-works")
    await page.getByLabel("Provider").selectOption({ label: "OpenAI" })
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.getByText("OpenAI answered.")).toBeVisible({ timeout: 20_000 })
    await expect(row(page, "OpenAI")).toContainText("API key")
    await page.getByRole("button", { name: "Get Ollama" }).click()
    expect(await opened(page)).toBe("https://ollama.com/download")
  })

  test("a provider that refuses says why beside its name", async ({ mount, page }) => {
    await mount("app-openrho-panels--your-keys")
    await page.getByLabel("Paste an API key").fill("sk-proj-lab-empty")
    await page.getByRole("button", { name: "Test and use" }).click()
    await expect(page.getByRole("alert")).toContainText("no credit")
    await expect(row(page, "OpenAI")).toContainText("No credit")
  })
})
