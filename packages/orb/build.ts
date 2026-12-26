import { cp, rm } from "node:fs/promises"
import path from "node:path"

const dir = import.meta.dir
process.chdir(dir)
await rm("dist", { recursive: true, force: true })
const orb = "../plugins/rho-orb/src/page"
const results = await Promise.all([
  Bun.build({
    entrypoints: ["src/main.ts"],
    outdir: "dist",
    naming: "main.cjs",
    target: "node",
    format: "cjs",
    external: ["electron"],
  }),
  Bun.build({
    entrypoints: [`${orb}/preload.ts`],
    outdir: "dist/page",
    naming: "preload.cjs",
    target: "node",
    format: "cjs",
    external: ["electron"],
  }),
  Bun.build({
    entrypoints: ["src/bar-preload.ts"],
    outdir: "dist/page",
    naming: "bar-preload.cjs",
    target: "node",
    format: "cjs",
    external: ["electron"],
  }),
  Bun.build({
    entrypoints: [`${orb}/orb.ts`],
    outdir: "dist/page",
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "pinned-three",
        setup: (builder) =>
          void builder.onResolve({ filter: /^\/vendor\/three\.module\.js$/ }, () => ({
            path: Bun.resolveSync("three", dir),
          })),
      },
    ],
  }),
])
if (results.some((result) => !result.success)) throw new AggregateError(results.flatMap((result) => result.logs))
await cp(path.join(orb, "orb.html"), "dist/page/orb.html")
await cp(path.join(orb, "still"), "dist/page/still", { recursive: true })
