import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

// The account's own page may show a password field, to change the password. Once the password was sent and the account
// shows, the window ends; a code the site still asks for keeps it open, though "Sign out" stands there too.
test("a password field on the account's own page does not keep the sign-in window open; a code does", async () => {
  const result = JSON.parse(
    await runElectronFixture({
      fixture: path.join(import.meta.dir, "electron-password-account.fixture.ts"),
      timeout: 120_000,
    }),
  )

  expect(result.stopped).toBeUndefined()
  expect(result.plain).toMatchObject({ outcome: "done" })
  expect(result.withField).toMatchObject({ outcome: "done" })
  expect(result.hiddenField).toMatchObject({ outcome: "done" })
  expect(result.withCode).toMatchObject({ outcome: "closed" })
}, 200_000)
