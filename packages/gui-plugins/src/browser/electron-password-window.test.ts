import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

// The sign-in window ends "done" only when it can see the account open: the password it filled was sent, or the page
// shows a way out. A page that greets the visitor before its form is drawn, and a form that is gone before the fill,
// must not be reported as a sign-in.
test("a greeting is no sign-in until the password was sent, and a form that is gone is no sign-in", async () => {
  const result = JSON.parse(
    await runElectronFixture({
      fixture: path.join(import.meta.dir, "electron-password-window.fixture.ts"),
      timeout: 120_000,
    }),
  )

  expect(result.stopped).toBeUndefined()
  // A form in the first HTML is filled and sent.
  expect(result.plain).toMatchObject({ outcome: "done", sends: 1 })
  // The greeting is in the first HTML; the form comes at five seconds and is filled and sent.
  expect(result.late).toMatchObject({ outcome: "done", sends: 1 })
  expect(result.late.ms).toBeGreaterThanOrEqual(5_000)
  // The greeting alone sends nothing, so it is no sign-in: the window waits for a form and then closes.
  expect(result.greet).toMatchObject({ outcome: "closed", sends: 0 })
  expect(result.greet.ms).toBeGreaterThanOrEqual(25_000)
  // The form was there when the page reported its fields and gone before the fill: nothing was sent, so no sign-in.
  expect(result.vanish).toMatchObject({ outcome: "closed", sends: 0 })
  expect(result.vanish.ms).toBeGreaterThanOrEqual(25_000)
  // A password that was not taken is never sent a second time by itself: that can lock the account.
  expect(result.again.sends).toBe(1)
  // Nor when the page draws a second form while the first is being filled.
  expect(result.anew.sends).toBeLessThanOrEqual(1)
}, 200_000) // Starting Electron takes seconds, and two of the pages take their half minute.
