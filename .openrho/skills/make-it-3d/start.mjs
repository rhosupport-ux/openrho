#!/usr/bin/env node
// node start.mjs <folder>: sets up a 3D piece: index.html, main.js, the kits, and three pinned packages from npm (three, esbuild, playwright-core).
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
const here = dirname(fileURLToPath(import.meta.url)), to = resolve(process.argv[2] || "."), put = (f, t) => existsSync(join(to, f)) || writeFileSync(join(to, f), t)
const pinned = { three: "0.180.0", esbuild: "0.25.10", "playwright-core": "1.55.1" }
mkdirSync(to, { recursive: true })
// Only what is not there yet: a second start keeps what was changed since the first.
for (const f of ["kits", "look.mjs", "pack.mjs"]) cpSync(join(here, f), join(to, f), { recursive: true, force: false })
// A folder that already has a package.json keeps it and its own versions, and gets what is missing of the three packages.
const pkg = join(to, "package.json")
const data = existsSync(pkg) ? JSON.parse(readFileSync(pkg, "utf8")) : { private: true, type: "module", scripts: { look: "node look.mjs", pack: "node pack.mjs" } }
data.dependencies = { ...Object.fromEntries(Object.entries(pinned).filter(([name]) => !data.devDependencies?.[name])), ...data.dependencies }
writeFileSync(pkg, JSON.stringify(data, null, 2) + "\n")
put("index.html", `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>3D</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#cfd8dc;font:16px/1.4 system-ui,sans-serif}</style>
<script type="importmap">{"imports":{"three":"./node_modules/three/build/three.module.js","three/addons/":"./node_modules/three/examples/jsm/"}}</script>
<script type="module" src="./main.js"></script>
</html>
`)
put("main.js", `import * as THREE from "three"
import { stage, mat, shaded } from "./kits/stage.js"

const s = stage({ sky: "day", look: [0, 1, 0], from: [5, 3.5, 7] })
`)
// A flaky network here is common; say what to do instead of a Node stack trace.
try { execFileSync("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: to, stdio: "inherit", shell: process.platform === "win32" }) }
catch (e) { console.error(`npm install failed (${e.status ?? e.code}). Run start.mjs again; if it keeps failing, npm cannot reach the registry.`); process.exit(1) }
// Say ready only when the packages are really there.
try { const require = createRequire(pkg); for (const name of Object.keys(pinned)) require.resolve(name) }
catch { console.error("npm install finished but three, esbuild or playwright-core is not there. Run start.mjs again; if it keeps failing, npm cannot reach the registry."); process.exit(1) }
console.log(`ready in ${to}: write main.js, then look: node look.mjs`)
