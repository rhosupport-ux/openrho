import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

test("house motion is pinned and unmodified", () => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url))
  const [source, ...lines] = read("PINNED").toString().trimEnd().split("\n")
  expect(source).toBe("rhobear75/rhobear-design@3f05888d190b769a3da3b3cc72673a9645b74c79 motion/")
  expect(lines.map(line => line.split("  ")[1]).sort()).toEqual(["motion.css", "motion.js", "tokens.json"])
  for (const line of lines) {
    const [hash, name] = line.split("  ")
    expect(createHash("sha256").update(read(name)).digest("hex")).toBe(hash)
  }
})
