import fs from "node:fs/promises"
import path from "node:path"
import { createHash } from "node:crypto"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

it.live("a published add-on is fetched, turned on, loaded by the engine, turned off and removed", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-addon-endpoint-")))
    const global = path.join(tmp.path, "global")
    const source = path.join(tmp.path, "source")
    const project = path.join(tmp.path, "project")
    const bytes = yield* Effect.promise(async () => {
      await Promise.all([global, project].map((directory) => fs.mkdir(directory, { recursive: true })))
      await fs.mkdir(path.join(source, "package"), { recursive: true })
      await fs.writeFile(
        path.join(source, "package", "package.json"),
        JSON.stringify({ name: "addon-probe", version: "1.0.0", exports: { "./gui-experimental": "./gui.cjs" } }),
      )
      await fs.writeFile(path.join(source, "package", "gui.cjs"), "module.exports = {}")
      await Bun.spawn(["tar", "-czf", "probe.tgz", "package"], { cwd: source }).exited
      return new Uint8Array(await Bun.file(path.join(source, "probe.tgz")).arrayBuffer())
    })
    const downloads = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          port: 0,
          fetch: (request): Response => {
            if (new URL(request.url).pathname === "/probe.tgz") return new Response(bytes)
            return Response.json({
              packages: [
                {
                  name: "addon-probe",
                  title: "Probe",
                  line: "Checks that add-ons load.",
                  price: "Free",
                  version: "1.0.0",
                  app: ">=2.5.10",
                  url: new URL("/probe.tgz", request.url).href,
                  sha256: createHash("sha256").update(bytes).digest("hex"),
                  size: bytes.byteLength,
                },
              ],
            })
          },
        }),
      ),
      (server) => Effect.promise(() => server.stop(true)),
    )
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.env.OPENRHO_ADDONS_URL = new URL("/packages.json", downloads.url).href
      }),
      () => Effect.sync(() => delete process.env.OPENRHO_ADDONS_URL),
    )
    const server = yield* startServer(global)
    const call = (method: string, route: string, body?: unknown) =>
      Effect.promise(async () => {
        const url = new URL(route, server.base)
        url.searchParams.set("location[directory]", project)
        const response = await fetch(url, {
          method,
          headers: { ...server.headers, ...(body ? { "content-type": "application/json" } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
        return { status: response.status, body: (await response.json()) as any }
      })
    const loaded = (want: boolean) =>
      Effect.gen(function* () {
        for (const _ of Array.from({ length: 100 })) {
          const plugins = yield* call("GET", "/api/plugin")
          if (plugins.body.data.some((plugin: any) => plugin.id === "addon-probe") === want) return true
          yield* Effect.sleep("100 millis")
        }
        return false
      })

    expect((yield* call("GET", "/api/experimental/addon")).body.items).toMatchObject([{ on: false }])
    const got = yield* call("POST", "/api/experimental/addon/addon-probe/install")
    expect(got.status).toBe(200)
    expect(got.body.items).toMatchObject([{ name: "addon-probe", installed: "1.0.0", on: true }])
    expect(yield* loaded(true)).toBe(true)
    expect((yield* call("GET", "/api/plugin/gui?id=addon-probe")).status).toBe(200)

    expect((yield* call("POST", "/api/experimental/addon/addon-probe/turn", { on: false })).body.items).toMatchObject([
      { installed: "1.0.0", on: false },
    ])
    expect(yield* loaded(false)).toBe(true)

    const removed = yield* call("DELETE", "/api/experimental/addon/addon-probe")
    expect(removed.body.items).toMatchObject([{ on: false }])
    expect(removed.body.items[0].installed).toBeUndefined()
    expect((yield* call("POST", "/api/experimental/addon/nothing/install")).status).toBe(400)
  }),
)
