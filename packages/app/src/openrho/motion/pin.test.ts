import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

test("house motion is pinned and unmodified", () => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url))
  const [source, ...lines] = read("PINNED").toString().trimEnd().split("\n")
  expect(source).toBe("rhobear75/rhobear-design@df19995d130fd25f2b330db6e71f03f2bd46ea50 motion/")
  expect(lines.map((line) => line.split("  ")[1]).sort()).toEqual(["gleam.js", "motion.css", "motion.js", "tokens.json"])

  for (const line of lines) {
    const [hash, name] = line.split("  ")
    expect(createHash("sha256").update(read(name)).digest("hex")).toBe(hash)
  }
})
