import { expect, test } from "bun:test"
import { DOORS } from "../../../app/src/openrho/doors"
import { go } from "../../src/feature-plugins/places/desktop"
import { DESKTOP, wayName, wayWords } from "../../src/feature-plugins/places/desktop-rows"

const app = (file: string) => Bun.file(`${import.meta.dir}/../../../app/src/${file}`).text()

/** The names in one list of the app's source. The terminal's types do not know the app's screens, so it is read. */
const names = (source: string, from: string, to: string, name: RegExp) => {
  const start = source.indexOf(from)
  const found = [...source.slice(start, source.indexOf(to, start)).matchAll(name)].map((match) => match[1]!)
  expect(start).toBeGreaterThan(-1)
  expect(found.length).toBeGreaterThan(9)
  return found
}

test("everything the desktop has stands in one row, and no row names a thing the desktop does not have", async () => {
  const panels = await app("openrho/panel-model.ts")
  const desktop = [
    ...Object.keys(DOORS),
    ...names(panels, "export type Panel =", "| MarketPanel", /\| "([\w-]+)"/g).map((name) => `panel:${name}`),
    ...names(panels, "MARKET_PANELS = [", "]", /"(\w+)"/g).map((name) => `panel:${name}`),
    ...names(await app("settings/pages.ts"), "pageLabels = {", "}", /^ {2}"?([\w-]+)"?:/gm).map(
      (name) => `settings:${name}`,
    ),
  ]
  const covered = DESKTOP.flatMap((thing) => thing.covers ?? [])
  expect(desktop.filter((name) => !covered.includes(name))).toEqual([])
  expect(covered.filter((name) => !desktop.includes(name))).toEqual([])
  expect(covered.filter((name, index) => covered.indexOf(name) !== index)).toEqual([])
})

test("no row is empty and no two have one name", () => {
  const names = DESKTOP.map((thing) => thing.name)
  expect(new Set(names).size).toBe(names.length)
  for (const thing of DESKTOP) {
    expect(wayName(thing.way).length).toBeGreaterThan(2)
    expect(wayWords(thing).length).toBeGreaterThan(10)
  }
})

test("every command a row runs is one the terminal has", async () => {
  const source = await Array.fromAsync(new Bun.Glob("**/*.{ts,tsx}").scan(`${import.meta.dir}/../../src`), (file) =>
    file.includes("places/desktop") ? "" : Bun.file(`${import.meta.dir}/../../src/${file}`).text(),
  )
  const all = source.join("\n")
  const missing = DESKTOP.flatMap((thing) =>
    thing.way.type === "command" && !new RegExp(`(id|name): "${thing.way.id.replaceAll(".", "\\.")}"`).test(all)
      ? [thing.way.id]
      : [],
  )
  expect(missing).toEqual([])

  // A row that tells the person what to type names only words the terminal knows.
  const told = DESKTOP.flatMap((thing) =>
    thing.way.type === "here" ? [...thing.way.how.matchAll(/\/([a-z-]+)/g)] : [],
  )
  expect(told.length).toBeGreaterThan(2)
  expect(told.map((match) => match[1]).filter((word) => !all.includes(`"${word}"`))).toEqual([])
})

test("Enter runs the command, says what to do, or opens the app's door", async () => {
  const did: string[] = []
  const context = {
    ui: {
      dialog: { clear: () => did.push("closed") },
      toast: { show: (input: { message: string }) => did.push(input.message) },
    },
    keymap: { commands: () => [{ id: "session.list" }], dispatch: (id: string) => did.push(`ran ${id}`) },
  }
  const press = async (name: string) => {
    did.length = 0
    // SAFETY: only what a row touches is there.
    go(context as never, DESKTOP.find((thing) => thing.name === name)!, (where) => did.push(`app: ${where}`))
    await Bun.sleep(1)
    return [...did]
  }
  expect(await press("Chats: find, open, delete")).toEqual(["closed", "ran session.list"])
  expect(await press("Find in this chat")).toEqual(["closed", "This needs an open chat. Open one, then type /find."])
  expect(await press("Run a command yourself")).toEqual(["closed", "Type ! first, then the command."])
  expect(await press("This chat on your phone")).toEqual([
    "closed",
    "This needs an open chat. Open one, then type /remote-control.",
  ])
  expect(await press("This whole computer on your phone")).toEqual([
    "closed",
    "Type /remote-control computer. It asks before anything opens.",
  ])
  expect(await press("Running work")).toEqual(["app: Running, under Places in the bar on the left"])
})
