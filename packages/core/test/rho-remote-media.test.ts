import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { remoteHandler } from "../src/rho/remote"

const inside = "a".repeat(64)
const outside = "b".repeat(64)
const dirs: string[] = []
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }) })

// This computer's server as the connector sees it on loopback: one chat in a project, one at home, a blob in each.
async function setup() {
  const base = await mkdtemp(join(tmpdir(), "rho-remote-media-"))
  dirs.push(base)
  const project = join(base, "project")
  const home = join(base, "home")
  await Promise.all([mkdir(project), mkdir(home), mkdir(join(base, "tmp"))])
  const forwarded: string[] = []
  const api = async (path: string, init: RequestInit = {}) => {
    const route = path.split("?")[0]
    if (route === "/api/info") return Response.json({ paths: { tmp: join(base, "tmp") } })
    if (route === "/api/project") return Response.json([{ canonical: project, sandboxes: [] }])
    if (route === "/api/session/ses_in") return Response.json({ data: { id: "ses_in", location: { directory: project } } })
    if (route === "/api/session/ses_out") return Response.json({ data: { id: "ses_out", location: { directory: home } } })
    forwarded.push(`${init.method ?? "GET"} ${route}`)
    if (route === "/api/session/ses_in/message") return Response.json({ data: [{ id: "msg_1", content: [{ type: "file", uri: `media:${inside}` }] }] })
    if (route === "/api/session/ses_out/message") return Response.json({ data: [{ id: "msg_2", content: [{ type: "file", uri: `media:${outside}` }] }] })
    if (route.startsWith("/api/experimental/media/")) return new Response("bytes")
    return Response.json({ ok: true })
  }
  const handle = remoteHandler(api, async () => new Response("sessions"), { home })
  const ask = (method: string, path: string, body?: unknown) =>
    handle(new Request(`http://computer.relay${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }))
  return { ask, forwarded }
}

test("a media blob is served only after a reachable chat has shown it; a blob of a chat outside the projects never is", async () => {
  const { ask, forwarded } = await setup()
  expect((await ask("GET", `/api/experimental/media/${inside}`)).status).toBe(403)
  expect((await ask("GET", "/api/session/ses_in/message")).status).toBe(200)
  expect((await ask("GET", `/api/experimental/media/${inside}`)).status).toBe(200)
  expect((await ask("GET", "/api/session/ses_out/message")).status).toBe(403)
  expect((await ask("GET", `/api/experimental/media/${outside}`)).status).toBe(403)
  expect(forwarded.filter((call) => call.includes(outside))).toEqual([])
})

test("a prompt may attach only media a reachable chat has shown", async () => {
  const { ask, forwarded } = await setup()
  await ask("GET", "/api/session/ses_in/message")
  const attach = (hash: string) => ask("POST", "/api/session/ses_in/prompt", { text: "look", files: [{ uri: `media:${hash}` }] })
  expect((await attach(outside)).status).toBe(403)
  expect((await attach(inside)).status).toBe(200)
  expect(forwarded.filter((call) => call === "POST /api/session/ses_in/prompt")).toHaveLength(1)
})
