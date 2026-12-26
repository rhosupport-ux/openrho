#!/usr/bin/env bun
/**
 * Writes the copy of the model catalog that OpenRho reads from its own address (models.rhobear.ai/catalog/v1/):
 * models.dev under the house rules, read through with the app's own parser. Run once a day, then upload both files.
 * Usage: bun script/house-models.ts <directory>
 */
import { rename } from "node:fs/promises"
import path from "node:path"
import { fetchModelsSnapshot } from "./models-snapshot"

const directory = process.argv[2]
if (!directory) throw new Error("Usage: house-models.ts <directory>")

// Throws on an error page, a cut-off body or a list with too few providers, so the last good files stay.
const list = await fetchModelsSnapshot(process.env.OPENRHO_MODELS_URL || "https://models.dev")
const digest = new Bun.CryptoHasher("sha256").update(list.text).digest("hex")
const write = async (name: string, text: string) => {
  const file = path.resolve(directory, name)
  await Bun.write(`${file}.new`, text)
  await rename(`${file}.new`, file)
}
await write("api.json", list.text)
await write("api.json.sha256", `${digest}  api.json\n`)
console.log(`Wrote ${list.providers} providers (${list.text.length} bytes), sha256 ${digest}`)
