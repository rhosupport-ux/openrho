import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

// A password typed into the sign-in form is only sent when that form is: a search on the same page is no sign-in, so
// nothing is offered to be saved.
test("another form on the sign-in page sends no password, so none is offered to be saved", async () => {
  const result = JSON.parse(
    await runElectronFixture({
      fixture: path.join(import.meta.dir, "electron-password-other-form.fixture.ts"),
      timeout: 120_000,
    }),
  )

  expect(result.stopped).toBeUndefined()
  expect(result.failed).toBeUndefined()
  expect(result.searchSubmit).toMatchObject({ url: "/search?q=shoes", asks: [], saved: [] })
  expect(result.signInButton).toMatchObject({ url: "/session", asks: ["save"], saved: [{ password: "Another-9!" }] })
}, 200_000)
