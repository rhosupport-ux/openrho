import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const QUOTES = 2_000

const broken = {
  script: `<!doctype html><title>t</title><body><script type="module">\n${'const a = "x";\n'.repeat(QUOTES)}`,
  style: `<!doctype html><style type="text/css">\n${'.a{content:"x"}\n'.repeat(QUOTES)}`,
  img: `<!doctype html><p>hi<img alt="a" ${'data-a="x" '.repeat(QUOTES)}`,
  link: `<!doctype html><link rel="stylesheet" ${"data-a='x' ".repeat(QUOTES)}`,
  source: `<!doctype html><picture><source ${'data-a="x" '.repeat(QUOTES)}`,
}

// Skipped on Windows as sqlite-node.test.ts is. The released engine runs on Node, whose patterns try every way to read a quote mark; Bun gives up after a while and
// hides it. The app reads a shared page again while an agent may still be writing it, so a half page is a usual one.
test.skipIf(process.platform === "win32" || !Bun.which("node"))(
  "a page that breaks off inside a tag is read at once by the released engine",
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "rho-pages-node-"))

    try {
      const entry = path.join(directory, "entry.ts")
      await Bun.write(
        entry,
        `import { inlinePage } from ${JSON.stringify(path.resolve(import.meta.dir, "../src/rho/pages.ts"))}
for (const [kind, html] of Object.entries(${JSON.stringify(broken)})) {
  await inlinePage(html, () => undefined)
  console.log(kind)
}
`,
      )
      const built = await Bun.build({ entrypoints: [entry], target: "node", outdir: directory, naming: "entry.mjs" })
      expect(built.success).toBe(true)

      const run = Bun.spawn(["node", path.join(directory, "entry.mjs")], {
        stdout: "pipe",
        stderr: "pipe",
        timeout: 10_000,
        killSignal: "SIGKILL",
      })

      expect((await new Response(run.stdout).text()).trim().split("\n")).toEqual(Object.keys(broken))
      expect(await run.exited).toBe(0)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
  30_000,
)
