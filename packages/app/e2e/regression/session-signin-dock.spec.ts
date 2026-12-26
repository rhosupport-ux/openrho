import { expect, test } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { expectSessionTitle } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

const directory = "C:/OpenRho/SearchSignIn"

const sessionID = "ses_search_signin"

const title = "Search sign-in card"

const signin = {
  id: "frm_search_signin",
  sessionID,
  title: "Sign in to search the web",
  metadata: { kind: "rhobear-signin" },
  fields: [
    {
      key: "status",
      type: "string",
      required: true,
      custom: false,
      options: [
        { value: "signed-in", label: "I have signed in" },
        { value: "skipped", label: "Go on without searching" },
      ],
    },
  ],
}

test("a search that waits for a sign-in offers one press, and can be passed by", async ({ page }) => {
  const replies: unknown[] = []
  // The mock drops the form once it is answered, as the server does.
  const state = { forms: [signin] }
  await mockWorkspace(page, {
    name: "SearchSignIn",
    directory,
    sessions: [{ id: sessionID, title }],
    forms: () => state.forms,
    onFormReply: (reply) => {
      replies.push(reply)
      state.forms = []
    },
  })
  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const card = page.locator('[data-component="session-signin-dock"]')
  await expect(card).toContainText("Sign in to search the web", { timeout: 60_000 })
  await expect(card.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  await page.screenshot({ path: process.env.SHOT ?? "test-results/search-signin.png" })
  await card.getByRole("button", { name: "Go on without searching" }).click()

  await expect(card).toHaveCount(0)
  expect(replies).toEqual([{ sessionID, formID: signin.id, body: { answer: { status: "skipped" } } }])
})
