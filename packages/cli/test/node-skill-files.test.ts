import { expect, test } from "bun:test"
import path from "node:path"

// The Node executable is bundled by vite, which takes a skill's file as text only where this plugin does.
test("every skill file the CLI carries as text goes into the Node build as text", async () => {
  const child = Bun.spawn([process.execPath, path.join(import.meta.dir, "node-skill-files.check.ts")], {
    cwd: path.resolve(import.meta.dir, ".."),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" })
  const result = JSON.parse(stdout.trim().split("\n").at(-1)!) as { count: number; missing: string[] }

  expect(result.count).toBeGreaterThan(0)
  expect(result.missing).toEqual([])
})
