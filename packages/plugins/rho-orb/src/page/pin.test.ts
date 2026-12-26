import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"

// This orb was approved as it is: its drawing files are copied, never edited here. Three comments were reworded for the
// repository's naming check; the code is the source's.
test("the orb's drawing files are pinned and unmodified", () => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url))
  const [source, ...lines] = read("PINNED").toString().trimEnd().split("\n")
  const pins = lines.map((line) => line.split("  "))

  const files = ["js", "rho1"].flatMap((dir) =>
    readdirSync(new URL(dir, import.meta.url))
      .filter((name) => name.endsWith(".js"))
      .map((name) => `${dir}/${name}`),
  )

  expect(source).toStartWith("rhobear75/rhobear-north-star@")
  expect(pins.map(([, name]) => name).sort()).toEqual(files.sort())
  pins.forEach(([hash, name]) => expect(createHash("sha256").update(read(name!)).digest("hex")).toBe(hash!))
})
