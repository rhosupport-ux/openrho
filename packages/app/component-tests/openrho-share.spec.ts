import { SHARING } from "../src/openrho/share-words"
import { expect, test } from "../../lab/playwright/test"

const LINK = /made\.example\.test\/page/

test("while sharing is off, the page an answer made is there and nothing speaks of a link", async ({ mount, page }) => {
  test.skip(SHARING, "sharing is on")
  await mount("app-openrho-share-made--shared")
  await expect(page.getByText("birthday-invitation.html")).toBeVisible()
  await expect(page.getByRole("button", { name: "Shared" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Share", exact: true })).toHaveCount(0)
  await expect(page.getByRole("link", { name: LINK })).toHaveCount(0)
})

test("while sharing is off, Credit and usage has no list of shared pages", async ({ mount, page }) => {
  test.skip(SHARING, "sharing is on")
  await mount("app-openrho-panels--credit-shared-pages")
  await expect(page.getByText("RHOBEAR keys")).toBeVisible()
  await expect(page.getByText("Pages you shared")).toHaveCount(0)
  await expect(page.getByText(LINK)).toHaveCount(0)
})

test.describe("sharing a made page", () => {
  test.skip(!SHARING, "page sharing is off")

  test("in a narrow chat the buttons go under the file's name, and the name stays", async ({ mount, page }) => {
    // As narrow as the chat column is with a file open beside it.
    await page.setViewportSize({ width: 540, height: 700 })
    await mount("app-openrho-share-made--not-shared")
    const name = page.getByText("birthday-invitation.html")
    const share = page.getByRole("button", { name: "Share", exact: true })
    await expect(share).toBeVisible()
    await expect.poll(() => name.evaluate((node) => node.clientWidth)).toBeGreaterThan(120)
    const nameBox = await name.boundingBox()
    const shareBox = await share.boundingBox()
    expect(shareBox!.y).toBeGreaterThan(nameBox!.y + nameBox!.height)
  })

  test("Share opens the sheet with the promise, and Make the link shows the link, Copy and Take it back", async ({
    mount,
    page,
  }) => {
    await mount("app-openrho-share-made--not-shared")
    await page.getByRole("button", { name: "Share", exact: true }).click()

    await expect(page.getByRole("dialog", { name: "Share this page" })).toBeVisible()
    await expect(
      page.getByText("Anybody with the link can open this page. You can take it back any time."),
    ).toBeVisible()

    await page.getByRole("button", { name: "Make the link" }).click()
    const dialog = page.getByRole("dialog", { name: "Share this page" })
    await expect(dialog.getByRole("link", { name: LINK })).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Copy" })).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Take it back" })).toBeVisible()
  })

  test("what the page names and does not take along is said beside the new link", async ({ mount, page }) => {
    await mount("app-openrho-share-made--missing")
    await page.getByRole("button", { name: "Share", exact: true }).click()
    await page.getByRole("button", { name: "Make the link" }).click()
    const words = "This did not come along, so the link opens without it: about.html, data/prices.json"
    await expect(page.getByRole("dialog").getByRole("link", { name: LINK })).toBeVisible()
    await expect(page.getByText(words)).toBeVisible()
    // The button that made the link is gone, and the keyboard still closes the sheet.
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByRole("button", { name: "Shared" }).click()
    await expect(page.getByText(words)).toBeVisible()
  })

  test("Escape closes the sheet, and the Share button is a button a keyboard can reach", async ({ mount, page }) => {
    await mount("app-openrho-share-made--not-shared")
    const share = page.getByRole("button", { name: "Share", exact: true })
    await share.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("dialog", { name: "Share this page" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
  })

  test("signed out, the sheet asks for the sign-in we already have", async ({ mount, page }) => {
    await mount("app-openrho-share-made--signed-out")
    await page.getByRole("button", { name: "Share", exact: true }).click()
    await expect(page.getByText("Sign in with RHOBEAR to share a page")).toBeVisible()
    await expect(page.locator("[data-component=openrho-signed-out]")).toBeVisible()
  })

  test("a shared page shows its link, and taking it back says the link opens nothing", async ({ mount, page }) => {
    await mount("app-openrho-share-made--shared")
    await expect(page.locator("[data-component=openrho-made]").getByRole("link", { name: LINK })).toBeVisible()
    await page.getByRole("button", { name: "Shared" }).click()
    await page.getByRole("button", { name: "Take it back" }).click()
    await expect(page.getByText("Taken back. The link opens nothing now.")).toBeVisible()
  })

  test("a take-back the server did not confirm says the link may still work", async ({ mount, page }) => {
    await mount("app-openrho-share-made--take-back-failed")
    await page.getByRole("button", { name: "Shared" }).click()
    await page.getByRole("button", { name: "Take it back" }).click()
    await expect(page.getByText("Could not take it back. The link may still work. Try again.")).toBeVisible()
  })

  test("a page from an older chat is taken back from the account's own list", async ({ mount, page }) => {
    await mount("app-openrho-panels--credit-shared-pages")
    const list = page
      .getByRole("region", { name: "Pages you shared" })
      .or(page.locator("section", { hasText: "Pages you shared" }))
    await expect(list.getByText("Birthday invitation")).toBeVisible()
    await expect(list.getByText(LINK)).toBeVisible()
    await list.getByRole("button", { name: "Take it back" }).click()
    await expect(list.getByText("Its link will open nothing any more, for anybody.")).toBeVisible()
    await list.getByRole("button", { name: "Take it back" }).click()
    await expect(page.getByText("Pages you shared")).toHaveCount(0)
  })

  test("nothing shared, no list in the account", async ({ mount, page }) => {
    await mount("app-openrho-panels--credit")
    await expect(page.getByText("RHOBEAR keys")).toBeVisible()
    await expect(page.getByText("Pages you shared")).toHaveCount(0)
  })

  test("a file changed since it was shared offers the new version", async ({ mount, page }) => {
    await mount("app-openrho-share-made--changed")
    const card = page.locator("[data-component=openrho-made]")
    await expect(card.getByRole("button", { name: "Share the new version" })).toBeVisible()
    await card.getByRole("button", { name: "Share the new version" }).click()
    await expect(
      page.getByRole("dialog", { name: "Share this page" }).getByRole("button", { name: "Share the new version" }),
    ).toBeVisible()
  })

  test("a page we took down shows no link and cannot be shared again", async ({ mount, page }) => {
    await mount("app-openrho-share-made--taken-down")
    const card = page.locator("[data-component=openrho-made]")
    await expect(card).toContainText("We took this page down after a report. Its link opens nothing.")
    await expect(page.getByRole("link", { name: LINK })).toHaveCount(0)
    await card.getByRole("button", { name: "Share", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Share this page" })
    await expect(dialog).toContainText("We took this page down after a report.")
    await expect(dialog.getByRole("button", { name: "Make the link" })).toHaveCount(0)
  })

  test("a file that is not a page has no Share button", async ({ mount, page }) => {
    await mount("app-openrho-share-made--not-a-page")
    await expect(page.getByRole("button", { name: "Share", exact: true })).toHaveCount(0)
  })

  test("a page outside the chat's folder has no Share button", async ({ mount, page }) => {
    await mount("app-openrho-share-made--outside")
    const card = page.locator("[data-component=openrho-made]")
    await expect(card).toContainText("birthday-invitation.html")
    await expect(page.getByRole("button", { name: "Share", exact: true })).toHaveCount(0)
  })

  test("a page named by an absolute path outside the chat's folder has no Share button", async ({ mount, page }) => {
    await mount("app-openrho-share-made--outside-absolute")
    const card = page.locator("[data-component=openrho-made]")
    await expect(card).toContainText("birthday-invitation.html")
    await expect(page.getByRole("button", { name: "Share", exact: true })).toHaveCount(0)
  })

  test("a shared page named with a .. in its path is still Shared", async ({ mount, page }) => {
    await mount("app-openrho-share-made--dot-dot")
    await expect(
      page.locator("[data-component=openrho-made]").getByRole("button", { name: "Shared", exact: true }),
    ).toBeVisible()
  })

  for (const [story, sentence] of [
    [
      "app-openrho-share-made--too-big",
      "This page is too big to share. It can be up to 5 MB, with a million letters at most.",
    ],
    ["app-openrho-share-made--too-many", "You already have 100 shared pages. Take one back before sharing another."],
    ["app-openrho-share-made--refused", "The safety check said no to this page. It was not shared."],
    [
      "app-openrho-share-made--pictures",
      "A shared page can hold up to 60 pictures (PNG, JPEG, WebP or GIF) and no videos, sound or other files.",
    ],
    ["app-openrho-share-made--blocked", "This account cannot share pages any more. Questions: support@rhobear.ai"],
    [
      "app-openrho-share-made--no-room",
      "Your shared pages take 100 MB together, and that is the most. Take one back to make room.",
    ],
    ["app-openrho-share-made--too-often", "That was a lot of sharing in a short time. Wait a while and try again."],
    ["app-openrho-share-made--sharing-off", "Sharing is not working right now. Try again in a little while."],
    ["app-openrho-share-made--offline", "This computer is not online. Check your connection and try again."],
    [
      "app-openrho-share-made--imports",
      "This page's script imports other files, and a shared page is one file. Share a page whose script needs nothing else.",
    ],
  ] as const)
    test(`a refused share says its own sentence: ${sentence}`, async ({ mount, page }) => {
      await mount(story)
      await page.getByRole("button", { name: "Share", exact: true }).click()
      await page.getByRole("button", { name: "Make the link" }).click()
      await expect(page.getByRole("alert")).toHaveText(sentence)
    })
})
