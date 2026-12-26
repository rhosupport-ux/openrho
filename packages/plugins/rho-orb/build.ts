import { cp, rm } from "node:fs/promises"
import path from "node:path"
import { build } from "vite"
import { gui } from "@openrho/plugin/gui/vite"

// Builds what the package ships into dist/: the app's half (gui-experimental.cjs) and the orb's own page. `bun pm pack`
// then makes the .tgz the add-on list names.
const dir = import.meta.dir

process.chdir(dir)
await rm("dist", { recursive: true, force: true })
await build({
  configFile: false,
  logLevel: "warn",
  plugins: [gui({ entry: "src/gui.ts" })],
  build: { minify: true },
})

const page = await Bun.build({
  entrypoints: ["src/page/orb.ts", "src/page/bubble.ts"],
  outdir: "dist/page",
  target: "browser",
  // One plain script: a page read from a folder may not load modules.
  format: "iife",
  minify: true,
  plugins: [
    {
      name: "pinned-three",
      // The drawing files are pinned as they are and name three.js by the address they had at their source.
      setup: (builder) =>
        void builder.onResolve({ filter: /^\/vendor\/three\.module\.js$/ }, () => ({
          path: Bun.resolveSync("three", dir),
        })),
    },
  ],
})

const preload = await Bun.build({
  entrypoints: ["src/page/preload.ts", "src/page/bubble-preload.ts"],
  outdir: "dist/page",
  naming: "[name].cjs",
  target: "node",
  format: "cjs",
  external: ["electron"],
})

if (!page.success || !preload.success) throw new AggregateError([...page.logs, ...preload.logs])
await cp(path.join("src", "page", "orb.html"), path.join("dist", "page", "orb.html"))
await cp(path.join("src", "page", "bubble.html"), path.join("dist", "page", "bubble.html"))
await cp(path.join("src", "page", "still"), path.join("dist", "page", "still"), { recursive: true })
