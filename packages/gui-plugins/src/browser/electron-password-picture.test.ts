import { expect, test } from "bun:test"
import path from "node:path"
import { runElectronFixture } from "./electron-run"

// A picture of a page that shows a saved password is refused, however the page writes it: as itself, with an HTML
// entity, or with a non-breaking space, which the page renders as one.
test(
  "a picture is refused for a password written with an entity or a non-breaking space",
  async () => {
    const result = JSON.parse(await runElectronFixture({ fixture: path.join(import.meta.dir, "electron-password-picture.fixture.ts"), timeout: 120_000 }))

    expect(result).toEqual({ "/plain": "shown", "/nbsp": "shown", "/numeric": "shown", "/hex": "shown", "/nothing": "no picture refused" })
  },
  120_000,
)
