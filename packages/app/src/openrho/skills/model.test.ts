import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import type { SkillInfo } from "@openrho/client/promise"
import { cardName, entries, GROUPS, isOff, matches, skillsWith, usedSkills, cameFrom } from "./model"

const shipped = path.resolve(import.meta.dir, "../../../../../.openrho/skills")

const pictures = path.resolve(import.meta.dir, "pictures")

const skill = (id: string, extra: Partial<SkillInfo> = {}) =>
  ({ id, name: id, path: `/skills/${id}/SKILL.md`, content: "", ...extra }) as SkillInfo

describe("the Skills page", () => {
  test("every skill the picker can choose has a plain name, a line and pictures", () => {
    const chosen = fs
      .readdirSync(shipped)
      .filter((id) => /\nod:\n {2}category:/.test(fs.readFileSync(path.join(shipped, id, "SKILL.md"), "utf8")))

    expect(chosen.length).toBe(58)

    for (const entry of entries(chosen.map((id) => skill(id)))) {
      expect([entry.id, entry.group]).not.toEqual([entry.id, "yours"])
      expect(entry.name).not.toBe(entry.id)

      // Motion is shown moving, not as two pictures.
      if (entry.id === "ui-motion") continue

      for (const side of [0, 1]) expect(fs.existsSync(path.join(pictures, `${entry.picture}-${side}.webp`))).toBe(true)
    }
  })

  test("the person's own come after ours, by name, and the app's own help stays out", () => {
    const list = entries([skill("zoo"), skill("typography"), skill("report"), skill("voice", { name: "A voice" })])
    expect(list.map((entry) => [entry.id, entry.group])).toEqual([
      ["typography", "craft"],
      ["voice", "yours"],
      ["zoo", "yours"],
    ])
  })

  test("a skill the engine carries for itself never stands under the person's own", () => {
    const core = path.resolve(import.meta.dir, "../../../../core/src")

    const ids = new Set(
      [...new Bun.Glob("**/*.ts").scanSync(core)].flatMap((file) =>
        [...fs.readFileSync(path.join(core, file), "utf8").matchAll(/"skill:\/\/([\w-]+)\/SKILL\.md"/g)].map(
          (hit) => hit[1]!,
        ),
      ),
    )

    expect(ids).toContain("codemode-agents")
    expect(entries([...ids].map((id) => skill(id)))).toEqual([])
  })

  test("every ShapeRho skill stands together under the things you print, and on the ShapeRho card", () => {
    const ids = fs.readdirSync(shipped).filter((id) => id.startsWith("shaperho-"))
    const list = entries(ids.map((id) => skill(id)))

    expect(ids).toHaveLength(11)
    expect(new Set(list.map((entry) => entry.group))).toEqual(new Set(["print"]))
    expect(GROUPS.everyday).toEqual(["everyday", "print"])
    expect(skillsWith("shaperho")).toBe(list.map((entry) => entry.name).join(", "))
  })

  test("a connector's card names its skills in plain words, and nothing for one without", () => {
    expect(skillsWith("search")).toBe("Look it up")
    expect(skillsWith("design")).toBe("Slides, Invoice, Price list")
    expect(skillsWith("voice")).toBe("Write it down, Find a voice")
    expect(skillsWith("reviews")).toBe("Answer a review")
    expect(skillsWith("composio")).toBeUndefined()
    expect(skillsWith("constructor")).toBeUndefined()
  })

  test("every skill we ship, and every one an add-on brings, has a plain name and pictures", () => {
    const file = path.resolve(import.meta.dir, "../../../../cli/src/rho-backgrounds.ts")

    const ids = new Set(
      [...fs.readFileSync(file, "utf8").matchAll(/^ {2}"([a-z-]+)\/SKILL\.md"/gm)].map((hit) => hit[1]!),
    )

    expect(ids.size).toBeGreaterThan(40)

    for (const entry of entries([...ids, "slides", "invoice", "price-list"].map((id) => skill(id)))) {
      expect([entry.id, entry.group]).not.toEqual([entry.id, "yours"])

      if (entry.id === "ui-motion") continue

      for (const side of [0, 1]) expect(fs.existsSync(path.join(pictures, `${entry.picture}-${side}.webp`))).toBe(true)
    }
  })

  test("a skill named like something every object has is still an ordinary skill", () => {
    expect(entries([skill("constructor", { name: "Mine" })])[0]).toMatchObject({ name: "Mine", group: "yours" })
    expect(cardName("constructor", "Mine")).toBe("Mine")
  })

  test("finds a skill by what people call it", () => {
    const [felt] = entries([
      skill("background-felt", { signals: { category: "look", triggers: ["billiards"], subjects: [], requires: [] } }),
    ])

    for (const word of ["pool", "BILLIARDS", "felt", ""]) expect(matches(felt!, word)).toBe(true)
    expect(matches(felt!, "bakery")).toBe(false)
  })

  test("off follows the last rule about that skill", () => {
    const rule = (resource: string, effect: string, action = "skill") => ({ action, resource, effect })
    expect(isOff("a", [])).toBe(false)
    expect(isOff("a", [rule("a", "deny")])).toBe(true)
    expect(isOff("a", [rule("b", "deny"), rule("a", "deny", "shell")])).toBe(false)
    expect(isOff("a", [rule("a", "deny"), rule("*", "allow")])).toBe(false)
  })

  test("reads what the app chose, and nothing from a message without it", () => {
    expect(usedSkills({ "openrho/skills": { typography: "every page", felt: 3 } })).toEqual([
      { id: "typography", why: "every page" },
    ])
    expect(usedSkills(undefined)).toEqual([])
    expect(usedSkills({ "openrho/skills": null })).toEqual([])
  })
})

test("a skill says where it came from", () => {
  const skill = (path: string, more = {}) => ({ id: "a", name: "a", content: "", path, ...more }) as SkillInfo

  expect(cameFrom(skill("/home/sam/.config/rho/skills/a/SKILL.md", { own: true }), "/home/sam")).toEqual({
    kind: "yours",
  })
  expect(cameFrom(skill("/home/sam/.claude/skills/a/SKILL.md"), "/home/sam/")).toEqual({ kind: "claude" })
  expect(cameFrom(skill("C:\\Work\\shop\\.claude\\skills\\a\\SKILL.md"), "C:\\Users\\sam")).toEqual({
    kind: "project",
    folder: "C:\\Work\\shop",
  })
  expect(cameFrom(skill("/x/a/SKILL.md", { from: "github.com/obra/superpowers" }), "/home/sam")).toEqual({
    kind: "github",
  })
})
