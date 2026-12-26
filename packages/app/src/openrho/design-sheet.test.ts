import { expect, test } from "bun:test"
import { Glob } from "bun"

// The house design sheet and OpenRho's own rules are equally strong, so the one loaded last wins. A second import in a
// screen that loads later (the hand-off's came with the chat) repainted the side bar and every button when it opened.
test("one stylesheet brings in the house design sheet, so opening a screen repaints nothing", async () => {
  const src = new URL("..", import.meta.url).pathname
  const found: string[] = []

  for await (const file of new Glob("**/*.css").scan(src))
    if (/@import[^;]*rhobear-design\/(tokens|components)\.css/.test(await Bun.file(`${src}${file}`).text())) found.push(file)

  expect(found).toEqual(["openrho/openrho.css"])
})
