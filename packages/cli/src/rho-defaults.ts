export * as RhoDefaults from "./rho-defaults"

import { oldConfigNames } from "@openrho/util/legacy-name"
import fs from "fs"
import path from "path"

// rho's starting settings. They go into rho's own config folder as an ordinary config file, so a person (or the agent
// helping them) can read and change them like any other setting.
const text = `{
  "$schema": "https://models.rhobear.ai/schemas/openrho/config.json",
  // rho's starting settings. Change anything here; delete this file and rho writes it again on its next start.
  // Another program's own model offer is off in rho.
  "plugins": ["-openrho.provider.openrho"]
}
`

const NAMES = ["openrho.jsonc", "openrho.json", ...oldConfigNames]

/** Writes the starting config when the folder has none yet; an existing config is never touched. */
export function seed(directory: string) {
  if (NAMES.some((name) => fs.existsSync(path.join(directory, name)))) return
  fs.mkdirSync(directory, { recursive: true })
  // `wx` fails rather than overwrite a config another rho process wrote a moment ago.
  fs.writeFileSync(path.join(directory, "openrho.jsonc"), text, { flag: "wx" })
}
