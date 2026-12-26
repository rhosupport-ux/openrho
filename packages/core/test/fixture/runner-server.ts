/** A stand-in for llama-server's router: the same flags, key and model list, from the same kind of preset file. */
export const SERVER = `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs"
const flag = (name) => process.argv[process.argv.indexOf(name) + 1]
if (process.argv.includes("--list-devices")) {
  console.log("Available devices:\\n  (none)")
  process.exit(0)
}
appendFileSync(process.argv[1] + ".runs", JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + "\\n")
const list = () => [...readFileSync(flag("--models-preset"), "utf8").matchAll(/^\\[(.+)\\]$/gm)].map((found) => ({ id: found[1] }))
let data = list()
await Bun.sleep(Number(process.env.FAKE_START_MS ?? 0))
Bun.serve({
  hostname: "127.0.0.1",
  port: Number(flag("--port")),
  fetch(request) {
    const url = new URL(request.url)
    if (request.headers.get("authorization") !== "Bearer " + process.env.LLAMA_API_KEY) return new Response("no", { status: 401 })
    if (url.searchParams.has("reload")) data = list()
    return Response.json({ data })
  },
})
`
