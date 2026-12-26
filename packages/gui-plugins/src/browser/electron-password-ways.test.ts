import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

const WAYS = ["/form", "/307", "/308", "/get", "/echo", "/fetch", "/beacon", "/worker", "/passkey"]

// A sign-in leaves a tab in many ways: the form, a redirect that passes it on, fetch, a beacon, a service worker, an
// address, and again on every reload, back and forward. Whichever it was, the agent that works in the tab afterwards
// gets the password from nothing it can ask for, and the site gets it once.
test(
  "no way a page sends a saved password or a passkey brings it to the agent",
  async () => {
    const result = JSON.parse(await runElectronFixture({ fixture: path.join(import.meta.dir, "electron-password-ways.fixture.ts"), timeout: 280_000 }))
    expect(result.stopped).toBeUndefined()

    for (const whose of ["person", "agent"])
      for (const way of WAYS)
        expect({ way: `${whose} ${way}`, ...result[`${whose} ${way}`] }).toMatchObject({
          way: `${whose} ${way}`,
          first: [],
          reloaded: [],
          back: [],
          forward: [],
          again: 0,
        })
    // The address a form sent by GET leaves behind is opened without it.
    expect(result["person /get"].url).toBe("/session")
    // The agent's own reload of such a page is refused in plain words, and the site hears nothing again.
    expect(result.refused).toContain("reloading it would send the sign-in again")
    expect(result.refusedSends).toBe(0)
    expect(result.next).toBe("reloaded")
    // No picture of a page that shows it, in its text or in a field's placeholder.
    expect(result.picture).toBe(1)
    expect(result.shown).toContain("shows a saved password")
    expect(result.placeholder).toContain("shows a saved password")
    // A six-digit PIN is no reason to refuse a picture of an order number.
    expect(result.order).toBe(1)
    // A password a page draws on a canvas, writes beside a node or keeps in a closed shadow root is in no text and no
    // field, and a picture of it would carry it; a canvas nobody can see still is no reason to refuse one.
    expect(result.canvas).toContain("draws on a canvas")
    expect(result.beside).toContain("shows a saved password")
    expect(result.shut).toContain("shows a saved password")
    expect(result.hiddenCanvas).toBe(1)
    // The agent's wait only observes: what the person filled stays in the field, and the page is not opened again.
    expect(result.wait).toEqual({ field: "Sommer-1! & more", url: "/form" })
    // Typed and not sent: gone before the agent looks. The site's own value stays, or a later save would lose it.
    expect(result.typed).toMatchObject({ value: ["from-the-site", ""] })
    // The page the agent gets is a new one: nothing of the sign-in is left in its memory.
    expect(result.memory).toMatchObject({ value: ["/memory", "undefined"] })
    expect(result.memoryHash).toMatchObject({ value: ["/memory#/account", "undefined"] })
    // Also where the page asks to stay, or its site answers with nothing: then the tab is blank.
    expect(result.stays).toMatchObject({ value: ["/stays", "undefined"] })
    expect(result.staysHash).toMatchObject({ value: ["/stays#/account", "undefined"] })
    expect(result.empty).toMatchObject({ value: ["blank", "undefined"] })
    // One yes fills one form.
    expect(result.twice).toBe("")
    // A page that writes the password into a dialog.
    expect(result.dialog).toContain("the dialog's text is not shown to you")
    expect(result.dismissed).not.toContain("Sommer")
    expect(result.after).not.toContain("Sommer")
    // The agent's own work is as before.
    expect(result.plain).toBe(true)
  },
  300_000,
)
