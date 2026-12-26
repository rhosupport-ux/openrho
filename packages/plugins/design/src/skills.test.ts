import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { SkillFile } from "@openrho/core/config/plugin/skill-file"
import { SkillPick } from "@openrho/core/skill/pick"

const root = path.resolve(import.meta.dir, "../skills")
const app = path.resolve(import.meta.dir, "../../../../.openrho/skills")
const load = (directory: string) =>
  fs.readdirSync(directory).flatMap((id) => {
    const file = path.join(directory, id, "SKILL.md")
    const read = SkillFile.parse(directory, file, fs.readFileSync(file, "utf8"))
    return read._tag === "Parsed" && read.skill.signals ? [{ ...read.skill, signals: read.skill.signals }] : []
  })
const ours = load(root)
const everything = [...load(app), ...ours]
const picked = (say: string) => SkillPick.pick(say, everything).ids as readonly string[]
const read = (...parts: string[]) => fs.readFileSync(path.join(root, ...parts), "utf8")

describe("what a person says brings the right one", () => {
  for (const [say, ids] of [
    ["make slides for my bakery's loan meeting", ["slides"]],
    ["i need a presentation about bees for my class", ["slides"]],
    ["powerpoint for monday, sales numbers", ["slides"]],
    ["make me an invoice for a client", ["invoice"]],
    ["price list for my nail salon i can print", ["price-list"]],
    ["slides about how we met, for our wedding anniversary", ["slides"]],
    ["make a presentation for the city council about the park", ["slides"]],
    ["pitch deck for my startup, something bold", ["slides"]],
    ["make slides about my grandpa", ["slides"]],
    ["bill for fixing a tap, 3 hours at 80", ["invoice"]],
  ] as const)
    test(say, () => expect(picked(say)).toEqual(ids))

  test("a website never gets any of it", () => {
    for (const say of ["make me a website for my bakery", "website for a nail salon with a price list", "email my slides to Tom"])
      expect([say, picked(say).filter((id) => ours.some((skill) => skill.id === id))]).toEqual([say, []])
  })
})

describe("what is copied into somebody's folder", () => {
  const pages = { slides: read("slides", "slides.html"), "price-list": read("price-list", "price-list.html"), invoice: read("invoice", "invoice.html") }

  for (const [id, page] of Object.entries(pages))
    test(`${id}: nothing from the internet`, () => expect(page).not.toMatch(/(?:src|href)="https?:|url\(["']?https?:/))

  test("a frame brings no words of ours into somebody's page", () => {
    for (const page of [pages.slides, pages["price-list"]])
      expect(page.slice(page.indexOf("<main"), page.indexOf("</main>")).replace(/<[^>]*>?/g, "").trim()).toBe("")
  })

  test("every font a page is told to use is one it gets", () => {
    const sheet = fs.readFileSync(path.join(root, "../shared/fonts.css"), "utf8")
    const has = new Set([...sheet.matchAll(/font-family: "([^"]+)"/g)].map((match) => match[1]))
    for (const id of ["slides", "price-list"]) {
      const line = read(id, "SKILL.md").split("\n").find((item) => item.includes("Two fonts at most"))!
      const named = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1])
      expect(named.length).toBeGreaterThan(8)
      expect(named.filter((name) => !has.has(name))).toEqual([])
    }
  })

  test("a check asks for the size it lets through", () => {
    for (const page of [read("slides", "deck", "deck.js"), pages["price-list"]]) {
      const [, least] = page.match(/size < (\d+)/)!
      expect(page).toContain(`use ${least} or more`)
    }
    expect(read("slides", "SKILL.md")).toContain("everything else 24 px or more")
  })

  test("nothing made up covers the small things too", () => {
    const slides = read("slides", "SKILL.md")
    for (const rule of ["how old or worn something is", "what a price covers", `No "every", "always" or "never" about them`]) expect(slides).toContain(rule)
    for (const id of ["invoice", "price-list"]) expect(read(id, "SKILL.md")).toMatch(/nothing about what (the work or )?a price includes/)
  })

  test("something wider than a slide does not make the browser print the whole deck smaller", () => {
    expect(read("slides", "deck", "stage.css")).toContain("contain: strict; break-after: page")
  })
})
