import { expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { seedBackgrounds } from "../src/rho-backgrounds"

test("installs all background skills and local images beside an existing config", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rho-backgrounds-"))
  try {
    fs.writeFileSync(path.join(directory, "opencode.json"), "{}")
    const skills = path.join(directory, "skills")
    const felt = path.join(skills, "background-felt")
    fs.mkdirSync(felt, { recursive: true })
    fs.writeFileSync(path.join(felt, "SKILL.md"), "User's own version")
    seedBackgrounds(directory)
    expect(fs.readdirSync(skills)).toHaveLength(23)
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
