import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { build } from "vite"
import { gui } from "@openrho/plugin/gui/vite"
import { SkillFile } from "@openrho/core/config/plugin/skill-file"
import manifest from "./package.json" with { type: "json" }

// Builds what the package ships into dist/: the server entry, the app's half (gui-experimental.cjs) and every skill with its fonts beside it, so a copied
// page needs nothing from the internet. `bun pm pack` then makes the .tgz the add-on list names.
const root = import.meta.dir
const out = path.join(root, "dist")
const packages = Object.keys(manifest.devDependencies).filter((name) => name.startsWith("@fontsource"))

/** Copies the fonts a style sheet names out of their pinned packages, with their licences. */
async function fonts(directory: string) {
  const sheet = path.join(root, "shared", "fonts.css")
  const files = new Set([...(await readFile(sheet, "utf8")).matchAll(/url\(([\w-]+\.woff2)\)/g)].map((match) => match[1]!))
  const licences = new Map<string, string>()
  await mkdir(directory, { recursive: true })
  await cp(sheet, path.join(directory, "fonts.css"))
  for (const file of files) {
    const owner = packages
      .filter((name) => file.startsWith(`${path.basename(name)}-latin`))
      .map((name) => path.dirname(Bun.resolveSync(`${name}/package.json`, root)))[0]
    if (!owner) throw new Error(`${sheet} names ${file}, which no font package has`)
    await cp(path.join(owner, "files", file), path.join(directory, file))
    licences.set(owner, await readFile(path.join(owner, "LICENSE"), "utf8"))
  }
  await writeFile(path.join(directory, "LICENSES.txt"), [...licences.values()].join(`\n\n${"-".repeat(80)}\n\n`))
}

await rm(out, { recursive: true, force: true })
await cp(path.join(root, "skills"), path.join(out, "skills"), { recursive: true })

const skills = []
for (const id of (await readdir(path.join(root, "skills"))).sort()) {
  const directory = path.join(out, "skills", id)
  const file = path.join(directory, "SKILL.md")
  const read = SkillFile.parse(path.dirname(directory), file, await readFile(file, "utf8"))
  if (read._tag !== "Parsed" || !read.skill.signals) throw new Error(`${id}: its header cannot be read`)
  const { path: _, ...skill } = read.skill
  skills.push(skill)
}
for (const directory of [path.join("slides", "deck"), "price-list"]) await fonts(path.join(out, "skills", directory, "fonts"))
await writeFile(path.join(out, "skills.json"), JSON.stringify(skills) + "\n")

const built = await Bun.build({ entrypoints: [path.join(root, "src", "server.ts")], outdir: out, target: "node", format: "esm" })
if (!built.success) throw new AggregateError(built.logs)
process.chdir(root)
await build({ configFile: false, logLevel: "warn", plugins: [gui()], build: { minify: true } })
console.log(`${skills.length} skills`)
