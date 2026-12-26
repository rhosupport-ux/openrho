import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

// Saved passwords in the pinned Electron, on real pages: what is filled, what is kept, what an agent's tab gets, and
// the window that signs in for the agent.
test(
  "the pinned Electron fills, keeps and withholds saved passwords",
  async () => {
    const result = JSON.parse(await runElectronFixture({ fixture: path.join(import.meta.dir, "electron-passwords.fixture.ts"), timeout: 280_000 }))

    expect(result.stopped ?? result.failed).toBeUndefined()
    // Offered with the account's name; filled only after the yes, and the page was not touched before.
    expect(result.offer).toEqual({ type: "fill", host: result.host, accounts: ["anna"] })
    expect(result.before).toEqual(["", ""])
    expect(result.filled).toEqual(["anna", "Sommer-1!"])
    // The page's own scripts find nothing of ours.
    expect(result.globals).toEqual([])
    // The agent takes the tab over: the fields are empty before its first command, and the log is dropped.
    expect(result.withdrawn).toEqual(["", ""])
    expect(result.forgotten).toBe(1)
    // A tab the agent can reach, a hidden form, a frame and another origin: no question, nothing filled.
    expect(result.agentTab).toEqual({ asks: 0, fields: ["", ""] })
    expect(result.hidden).toBe(0)
    expect(result.framed).toBe(0)
    expect(result.elsewhere).toBe(0)
    // A sent sign-in is offered to be saved once the site took it, and not when the site refused it.
    expect(result.save).toEqual({ type: "save", host: result.host, accounts: ["ben"] })
    expect(result.saved).toEqual(["anna", "ben"])
    expect(result.refused).toBe(0)
    // A sign-in in two steps is one sign-in.
    expect(result.steps).toEqual({ type: "save", host: result.host, accounts: ["cleo"] })
    // A password sent without a name, elsewhere or in the same tab later, never replaces the last name's.
    expect(result.alone).toEqual({ type: "save", host: result.host, accounts: [""] })
    expect(result.sameTab).toEqual({ type: "save", host: result.host, accounts: [""] })
    expect(result.poison).toEqual({ text: "the document", asks: 0 })
    // The agent's sign-in: done in its own window, the browser has the cookie, and the window is gone.
    expect(result.window).toBe("done")
    expect(result.cookie).toBe("anna")
    expect(result.windowsLeft).toBe(1)
    // The site wants a code: the window stays until the person is through.
    expect(result.codeWaits).toBe(true)
    expect(result.codeEnd).toBe("done")
    // A name alone and then a code the person finishes: the site shows the account open, so the window ends "done".
    expect(result.namedCode).toBe("done")
    expect(result.puzzle).toEqual(["waits", "done"])
    expect(result.odd).toEqual(["waits", "done"])
    expect(result.already).toBe("closed")
    // A form that comes after nine seconds is still filled, and an account page called "security" is no step for ever.
    expect(result.late).toBe("done")
    expect(result.security).toBe("done")
    // A refusal with no form is never a sign-in, and the password it refused never replaces the saved one. A signed-in
    // page with an email field and "Continue" is no further step, and one click on it is no work at a step. A page whose
    // address speaks of a step waits half a minute and ends; a site that does not answer is "failed". A page that speaks
    // of failures and has a way to sign out is open; a welcome beside "Sign in" is not.
    expect({
      lockedWindow: result.lockedWindow,
      pictureWindow: result.pictureWindow,
      lockedAsks: result.lockedAsks,
      lockedKept: result.lockedKept,
      continueWindow: result.continueWindow,
      clickWindow: result.clickWindow,
      verifyWindow: result.verifyWindow,
      challengeWindow: result.challengeWindow,
      unreachable: result.unreachable,
      newsWindow: result.newsWindow,
      outWindow: result.outWindow,
      frontAsks: result.frontAsks,
    }).toEqual({
      lockedWindow: "waits",
      pictureWindow: "waits",
      lockedAsks: 0,
      lockedKept: "Sommer-1!",
      continueWindow: "done",
      clickWindow: "done",
      verifyWindow: "done late",
      challengeWindow: "done late",
      unreachable: "failed",
      newsWindow: "done",
      outWindow: "waits",
      frontAsks: 0,
    })
    // Stopped before the window was made: none is made, and nothing is sent.
    expect(result.stoppedWindows).toBe(1)
    expect(result.stoppedSign).toEqual(["closed", 0])
    // A wrong password is sent once, never again and again.
    expect(result.wrongSends).toBe(1)
    expect(result.wrongEnd).toBe("closed")
    // Closed by the person is "closed", also while the page is still on its way.
    expect(result.closedEarly).toBe("closed")
    expect(result.closedLate).toBe("closed")
    // Also from a page that asks whether they are sure.
    expect(result.closedSure).toBe("closed")
  },
  300_000,
)
