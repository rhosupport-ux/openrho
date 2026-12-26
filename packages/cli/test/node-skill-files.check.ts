// Run by node-skill-files.test.ts in a child process: the vite config loads the solid plugin, which must stay out of the
// shared test process (the package's tests run with --no-isolate).
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Plugin } from "vite"
import { nodeTarget } from "../src/node/target"
import { mainConfig } from "../vite.node.config"

const source = path.resolve(import.meta.dir, "../src/rho-backgrounds.ts")
const imports = [...(await readFile(source, "utf8")).matchAll(/from "([^"]+)" with \{ type: "text" \}/g)].map(
  (match) => match[1],
)
const config = mainConfig({
  version: "local",
  channel: "local",
  assetHash: "local",
  target: nodeTarget(process.platform, process.arch),
})
const plugin = (config.plugins as Plugin[]).find((item) => item.name?.endsWith(":raw-text"))!
const resolveId = plugin.resolveId as (id: string, importer: string) => string | undefined
const load = plugin.load as (id: string) => Promise<string | undefined>
const bundled = await Promise.all(
  imports.map(async (name) => {
    const id = resolveId(name, source) ?? path.resolve(path.dirname(source), name)
    // A name ending in .css goes to the style sheet reader, whatever was loaded for it.
    return !/\.css($|\?)/.test(id) && (await load(id))?.startsWith("export default ")
  }),
)

console.log(JSON.stringify({ count: imports.length, missing: imports.filter((_, index) => !bundled[index]) }))
