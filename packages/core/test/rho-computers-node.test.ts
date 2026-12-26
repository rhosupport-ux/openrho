import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

// Node refuses to send a streamed body unless it is told that nothing is read before it is sent; Bun does not ask.
test.skipIf(process.platform === "win32" || !Bun.which("node"))(
  "a message reaches the other computer from an engine that runs on Node",
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "rho-computers-node-"))
    const cloud = Bun.serve({ port: 0, fetch: async (request) => new Response(`got ${await request.text()}`) })

    try {
      const entry = path.join(directory, "entry.ts")
      await Bun.write(
        entry,
        `import { computerCall } from ${JSON.stringify(path.resolve(import.meta.dir, "../src/rho/computers.ts"))}
const answer = await computerCall("http://127.0.0.1:${cloud.port}", "synthetic-session", {
  id: "22222222-2222-4222-8222-222222222222",
  method: "POST",
  path: "/api/session/ses_1/prompt",
  headers: new Headers({ "content-type": "text/plain" }),
  body: new Response("hello").body,
  signal: new AbortController().signal,
})
console.log(await answer.text())
`,
      )
      const built = await Bun.build({ entrypoints: [entry], target: "node", outdir: directory, naming: "entry.mjs" })
      expect(built.success).toBe(true)

      const run = Bun.spawn(["node", path.join(directory, "entry.mjs")], { stdout: "pipe", stderr: "pipe" })
      expect((await new Response(run.stdout).text()).trim()).toBe("got hello")
    } finally {
      void cloud.stop(true)
      await rm(directory, { recursive: true, force: true })
    }
  },
  30_000,
)
