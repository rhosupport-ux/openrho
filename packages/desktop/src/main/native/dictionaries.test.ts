import { expect, test } from "bun:test"
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DICTIONARY_URL, licensed, seedDictionaries } from "./dictionaries"

test("dictionaries come from our own address, and only the languages whose licence we could read", () => {
  expect(new URL(DICTIONARY_URL).hostname).toBe("models.rhobear.ai")
  expect(DICTIONARY_URL.endsWith("/")).toBe(true)
  expect(licensed(["af", "da", "de-DE", "en-US", "fo", "fr", "sq"])).toEqual(["de-DE", "en-US", "fr"])
})

test("the English that ships is put where the spell checker looks, and what is there stays", () => {
  const from = mkdtempSync(join(tmpdir(), "dictionaries-from-"))
  const to = join(mkdtempSync(join(tmpdir(), "dictionaries-to-")), "Dictionaries")
  writeFileSync(join(from, "en-US-10-1.bdic"), "shipped")
  writeFileSync(join(from, "README_en_US.txt"), "credit")
  seedDictionaries(from, to)
  writeFileSync(join(to, "en-US-10-1.bdic"), "theirs")
  seedDictionaries(from, to)
  expect(readdirSync(to)).toEqual(["en-US-10-1.bdic"])
  expect(readFileSync(join(to, "en-US-10-1.bdic"), "utf8")).toBe("theirs")
})
