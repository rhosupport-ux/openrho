import { expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { seedBackgrounds } from "../src/rho-backgrounds"

test("installs the background and design rule skills and local images beside an existing config", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  try {
    fs.writeFileSync(path.join(directory, "opencode.json"), "{}")
    const skills = path.join(directory, "skills")
    const felt = path.join(skills, "background-felt")
    fs.mkdirSync(felt, { recursive: true })
    fs.writeFileSync(path.join(felt, "SKILL.md"), "User's own version")
    const water = path.join(skills, "background-water-ripples")
    fs.mkdirSync(water, { recursive: true })
    fs.copyFileSync(path.join(import.meta.dir, "fixtures-v1-water-ripples.md"), path.join(water, "SKILL.md"))
    fs.writeFileSync(path.join(directory, ".background-skills-v1"), "")
    seedBackgrounds(directory)
    expect(fs.readdirSync(skills)).toHaveLength(34)
    expect(fs.readFileSync(path.join(water, "SKILL.md"), "utf8")).toContain("bgLife(")
    expect(fs.readFileSync(path.join(skills, "background-design", "qa.mjs"), "utf8")).toContain("export async function runQA")
    expect(fs.readFileSync(path.join(skills, "background-design", "life.js"), "utf8")).toContain("function bgLife")
    expect(fs.readFileSync(path.join(skills, "frontend-design", "LICENSE.txt"), "utf8")).toContain("Apache License")
    expect(fs.readFileSync(path.join(skills, "design-rules", "run.mjs"), "utf8")).toContain("export async function runRules")
    expect(fs.readFileSync(path.join(skills, "oklch-colour", "oklch_check.py"), "utf8")).toContain("def ")
    for (const name of ["ui-states", "ux-laws", "ui-motion", "typography", "oklch-colour", "depth-light", "corners-spacing", "honest-commerce", "saas-flows"]) {
      expect(fs.readFileSync(path.join(skills, name, "SKILL.md"), "utf8")).toContain(`name: ${name}`)
    }
    expect(fs.readFileSync(path.join(felt, "SKILL.md"), "utf8")).toBe("User's own version")
    expect(fs.readFileSync(path.join(skills, "background-design", "SKILL.md"), "utf8")).toContain("name: background-design")
    for (const name of ["background-blurred-photo", "background-impressionist-painting"]) {
      expect(fs.readFileSync(path.join(skills, name, "art.webp")).subarray(8, 12).toString()).toBe("WEBP")
    }
    fs.rmSync(path.join(skills, "background-design"), { recursive: true })
    seedBackgrounds(directory)
    expect(fs.existsSync(path.join(skills, "background-design"))).toBe(false)
    expect(fs.readFileSync(path.join(directory, "opencode.json"), "utf8")).toBe("{}")
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
