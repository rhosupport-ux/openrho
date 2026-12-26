import { expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { seedBackgrounds } from "../src/rho-backgrounds"

test("installs the background and design rule skills and local images beside an existing config", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  try {
    fs.writeFileSync(path.join(directory, "openrho.json"), "{}")
    const skills = path.join(directory, "skills")
    const felt = path.join(skills, "background-felt")
    fs.mkdirSync(felt, { recursive: true })
    fs.writeFileSync(path.join(felt, "SKILL.md"), "User's own version")
    const water = path.join(skills, "background-water-ripples")
    fs.mkdirSync(water, { recursive: true })
    fs.copyFileSync(path.join(import.meta.dir, "fixtures-v1-water-ripples.md"), path.join(water, "SKILL.md"))
    fs.writeFileSync(path.join(directory, ".background-skills-v1"), "")
    fs.writeFileSync(path.join(directory, ".design-skills-v2"), "")
    seedBackgrounds(directory)
    expect(fs.readdirSync(skills)).toHaveLength(62)
    expect(fs.readFileSync(path.join(water, "background.js"), "utf8")).toContain("bgLife(")
    expect(fs.readFileSync(path.join(skills, "typography", "FULL.md"), "utf8")).toContain("# Type")
    expect(fs.readFileSync(path.join(water, "SKILL.md"), "utf8")).toContain("triggers:")
    expect(fs.readFileSync(path.join(skills, "background-design", "qa.mjs"), "utf8")).toContain(
      "export async function runQA",
    )
    expect(fs.readFileSync(path.join(skills, "background-design", "life.js"), "utf8")).toContain("function bgLife")
    expect(fs.readFileSync(path.join(skills, "frontend-design", "LICENSE.txt"), "utf8")).toContain("Apache License")
    expect(fs.readFileSync(path.join(skills, "design-rules", "run.mjs"), "utf8")).toContain(
      "export async function runRules",
    )
    expect(fs.readFileSync(path.join(skills, "oklch-colour", "oklch_check.py"), "utf8")).toContain("def ")
    for (const name of [
      "ui-states",
      "ux-laws",
      "ui-motion",
      "typography",
      "oklch-colour",
      "depth-light",
      "corners-spacing",
      "honest-commerce",
      "saas-flows",
      "whiteboard",
      "shape-it",
    ]) {
      expect(fs.readFileSync(path.join(skills, name, "SKILL.md"), "utf8")).toContain(`name: ${name}`)
    }
    expect(fs.readFileSync(path.join(felt, "SKILL.md"), "utf8")).toBe("User's own version")
    expect(fs.readFileSync(path.join(skills, "background-design", "SKILL.md"), "utf8")).toContain(
      "name: background-design",
    )
    for (const name of ["background-blurred-photo", "background-impressionist-painting"]) {
      expect(
        fs
          .readFileSync(path.join(skills, name, "art.webp"))
          .subarray(8, 12)
          .toString(),
      ).toBe("WEBP")
    }
    fs.rmSync(path.join(skills, "background-design"), { recursive: true })
    seedBackgrounds(directory)
    expect(fs.existsSync(path.join(skills, "background-design"))).toBe(false)
    expect(fs.readFileSync(path.join(directory, "openrho.json"), "utf8")).toBe("{}")
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("an install of version 7 gets make-it-3d whole, and nothing its person deleted", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  const skills = path.join(directory, "skills")
  const source = path.resolve(import.meta.dir, "../../../.openrho/skills/make-it-3d")

  const names = fs
    .readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(source, path.join(entry.parentPath, entry.name)))
    .sort()

  const read = (root: string) => names.map((name) => fs.readFileSync(path.join(root, name), "utf8"))

  try {
    seedBackgrounds(directory)
    for (const name of ["make-it-3d", "shape-it"]) fs.rmSync(path.join(skills, name), { recursive: true })
    fs.rmSync(path.join(directory, ".design-skills-v8"))
    fs.writeFileSync(path.join(directory, ".design-skills-v7"), "")

    seedBackgrounds(directory)

    expect(names).toContain(path.join("kits", "moves.js"))
    expect(read(path.join(skills, "make-it-3d"))).toEqual(read(source))
    expect(fs.existsSync(path.join(skills, "shape-it"))).toBe(false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("brings an install of version 3 up to date without touching what the person changed or deleted", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  const skills = path.join(directory, "skills")
  const file = (...parts: string[]) => path.join(skills, ...parts)

  try {
    fs.mkdirSync(file("typography"), { recursive: true })
    fs.copyFileSync(path.join(import.meta.dir, "fixtures-v3-typography.md"), file("typography", "SKILL.md"))
    fs.mkdirSync(file("ui-motion"))
    fs.writeFileSync(file("ui-motion", "SKILL.md"), "User's own version")
    fs.writeFileSync(path.join(directory, ".design-skills-v3"), "")

    seedBackgrounds(directory)

    expect(fs.readFileSync(file("typography", "SKILL.md"), "utf8")).toContain("(c) 2026 Sun Sponge, LLC")
    expect(fs.readFileSync(file("ui-motion", "SKILL.md"), "utf8")).toBe("User's own version")
    expect(fs.existsSync(file("ui-motion", "DETAILS.md"))).toBe(true)
    expect(fs.existsSync(file("bottom-sheet-system", "reference", "recipes.md"))).toBe(true)
    expect(fs.existsSync(file("design-study", "tools", "capture.js"))).toBe(true)
    // The other skills were deleted by the person after version 3 put them there.
    expect(fs.readdirSync(skills).sort()).toEqual([
      "answer-a-review",
      "bottom-sheet-system",
      "design-study",
      "make-a-picture",
      "make-it-3d",
      "order-a-server",
      "pick-a-voice",
      "read-a-picture",
      "shape-it",
      "shaperho-faster",
      "shaperho-figure",
      "shaperho-kit",
      "shaperho-match-picture",
      "shaperho-measured-part",
      "shaperho-moving",
      "shaperho-personalise",
      "shaperho-print-ready",
      "shaperho-strong",
      "shaperho-surface",
      "shaperho-wires",
      "typography",
      "ui-motion",
      "web-research",
      "whiteboard",
      "write-down-audio",
    ])
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("an install of version 4 gets the new skills, and what its person deleted stays deleted", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  const skills = path.join(directory, "skills")

  try {
    seedBackgrounds(directory)
    fs.rmSync(path.join(directory, ".design-skills-v8"))
    fs.writeFileSync(path.join(directory, ".design-skills-v3"), "")
    fs.writeFileSync(path.join(directory, ".design-skills-v4"), "")
    for (const name of ["web-research", "make-a-picture", "redesign"])
      fs.rmSync(path.join(skills, name), { recursive: true })

    seedBackgrounds(directory)

    expect(fs.existsSync(path.join(skills, "make-a-picture", "SKILL.md"))).toBe(true)
    expect(fs.existsSync(path.join(skills, "web-research"))).toBe(false)
    expect(fs.existsSync(path.join(skills, "redesign"))).toBe(false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("an install of version 5, which had no ShapeRho skills and no whiteboard yet, gets them, and nothing its person deleted", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  const skills = path.join(directory, "skills")

  try {
    seedBackgrounds(directory)
    for (const name of fs
      .readdirSync(skills)
      .filter((name) => ["whiteboard", "make-a-picture"].includes(name) || name.startsWith("shaperho-")))
      fs.rmSync(path.join(skills, name), { recursive: true })
    fs.rmSync(path.join(directory, ".design-skills-v8"), { force: true })
    fs.writeFileSync(path.join(directory, ".design-skills-v5"), "")

    seedBackgrounds(directory)

    expect(fs.readFileSync(path.join(skills, "whiteboard", "SKILL.md"), "utf8")).toContain("name: whiteboard")
    expect(fs.existsSync(path.join(directory, ".design-skills-v8"))).toBe(true)
    expect(fs.readdirSync(skills).filter((name) => name.startsWith("shaperho-"))).toHaveLength(11)
    expect(fs.existsSync(path.join(skills, "make-a-picture"))).toBe(false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("a skill for a connector names only tools that connector's card opens, or says so", () => {
  const read = (name: string) =>
    fs.readFileSync(path.join(import.meta.dir, "../../../.openrho/skills", name, "SKILL.md"), "utf8")
  const tools = (name: string) =>
    [
      ...new Set(
        [...read(name).matchAll(/`((?:image|imagine|sight|speech|voices|servers)[._][a-z_]+)`/g)].map((hit) => hit[1]!),
      ),
    ].sort()

  expect(tools("make-a-picture")).toEqual(["image.edit", "image.generate"])
  expect(tools("read-a-picture")).toEqual(["sight.describe", "sight.read"])
  expect(tools("write-down-audio")).toEqual(["speech.transcribe"])
  expect(tools("pick-a-voice")).toEqual(["voices.list", "voices.sample", "voices.style_set"])
  expect(tools("order-a-server")).toEqual(["servers.list", "servers.order", "servers.status"])
  expect(tools("answer-a-review")).toEqual([])
})

test("an install of version 6 gets the skill for 3D models", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  const skill = path.join(directory, "skills", "shape-it")

  try {
    seedBackgrounds(directory)
    fs.rmSync(skill, { recursive: true })
    fs.rmSync(path.join(directory, ".design-skills-v8"))
    fs.writeFileSync(path.join(directory, ".design-skills-v6"), "")

    seedBackgrounds(directory)

    expect(fs.readFileSync(path.join(skill, "SKILL.md"), "utf8")).toContain("name: shape-it")
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("the ShapeRho skills name only tools the connector has", () => {
  const root = path.join(import.meta.dir, "../../../.openrho/skills")
  const names = fs.readdirSync(root).filter((name) => name.startsWith("shaperho-"))
  // Without the skills this test would pass on nothing.
  expect(names).toHaveLength(11)
  const text = names.map((name) => fs.readFileSync(path.join(root, name, "SKILL.md"), "utf8")).join("\n")

  // Read from the connector's own list of tools, 24 December 2026.
  const known = [
    "area_edit",
    "assembly_steps",
    "design_note",
    "estimate",
    "export",
    "filaments",
    "fit_bed",
    "make",
    "makerworld",
    "part_add",
    "part_bands",
    "part_clicker",
    "part_combine",
    "part_copy",
    "part_cut",
    "part_filament",
    "part_flexi",
    "part_infill",
    "part_paint",
    "part_puzzle",
    "part_repair",
    "part_reshape",
    "part_shelf_sitter",
    "part_stamp",
    "part_text",
    "part_texture",
    "part_transform",
    "plates",
    "presets",
    "print_check",
    "print_fix",
    "project_get",
    "project_new",
    "render",
  ]

  const used = [...new Set([...text.matchAll(/`shaperho\.([a-z_]+)`/g)].map((hit) => hit[1]!))]
  // A skill that names no tool at all would leave this check empty.
  expect(used.length).toBeGreaterThan(0)
  expect(used.filter((tool) => !known.includes(tool))).toEqual([])
})
