import { expect, test } from "bun:test"
import { createAppFixture } from "../fixture/app"
import { directory, json } from "../fixture/tui-client"

test("/market Add ShapeRho, not signed in, opens the sign-in right there", async () => {
  const location = { directory, project: { id: "proj_test", directory, canonical: directory } }
  const patches: { mcp?: object; permissions?: object[] }[] = []
  const asked: string[] = []
  let signedIn = false
  let applied = false
  await using app = await createAppFixture({
    config: { animations: false },
    fetch: async (url, request) => {
      // As the engine does: the write is answered first, and shows in the settings and the server list a moment later.
      const patch = applied ? patches.at(-1) : undefined
      if (url.pathname === "/api/config") return json(patch ? [{ type: "document", writable: true, info: patch }] : [])
      if (url.pathname === "/api/guard/folder") return json({ location, data: [] })
      if (url.pathname === "/api/mcp")
        return json({
          location,
          data: patch
            ? [
                {
                  name: "rhobear",
                  integrationID: "rhobear",
                  status: signedIn ? { status: "connected" } : { status: "needs_auth", error: "sign in" },
                },
              ]
            : [],
        })
      if (url.pathname === "/api/integration")
        return json({
          location,
          data: patch
            ? [
                {
                  id: "rhobear",
                  name: "rhobear",
                  metadata: { source: "mcp" },
                  methods: [{ type: "oauth", id: "oauth", label: "OAuth" }],
                  connections: [],
                },
              ]
            : [],
        })
      if (url.pathname === "/api/integration/rhobear/connect/oauth") {
        asked.push(url.pathname)
        return json({
          location,
          data: {
            attemptID: "con_test",
            url: "https://sign-in.example/authorize",
            instructions: "Authorize rhobear in your browser.",
            mode: "auto",
            time: { created: Date.now(), expires: Date.now() + 60_000 },
          },
        })
      }
      if (url.pathname.startsWith("/api/integration/rhobear/connect/oauth/"))
        return json({
          location,
          data: {
            status: signedIn ? "complete" : "pending",
            time: { created: Date.now(), expires: Date.now() + 60_000 },
          },
        })
      if (url.pathname !== "/api/experimental/config" || request.method !== "PATCH") return undefined
      patches.push(await request.json())
      // What the engine announces once it has applied the write: the settings, then the new server and its sign-in.
      const where = { directory: location.directory }
      setTimeout(() => {
        applied = true
        for (const [type, data] of [
          ["config.updated", {}],
          ["mcp.status.changed", { server: "rhobear" }],
          ["integration.updated", {}],
        ] as const)
          app.events.emit({ id: `evt_${type}`, created: Date.now(), type, location: where, data } as never)
      }, 800)
      return new Response(null, { status: 204 })
    },
  })
  await app.ready
  await app.waitForFrame((frame) => frame.includes("commands"))
  await app.mockInput.typeText("/market")
  await app.waitForFrame((frame) => frame.includes("/market"))
  app.mockInput.pressEnter()
  await app.waitForFrame((frame) => frame.includes("Marketplace"))
  await app.mockInput.typeText("shaperho")
  await app.waitForFrame((frame) => frame.includes("ShapeRho 3D"))
  await Bun.sleep(300)
  app.mockInput.pressEnter()
  await app.waitForFrame((frame) => frame.includes("Add ShapeRho 3D?"))
  app.mockInput.pressEnter()
  await Bun.sleep(2000)

  expect(patches).toHaveLength(1)
  expect(app.captureCharFrame()).toContain("https://sign-in.example/authorize")
  expect(asked).toHaveLength(1)

  // The person allows it in the browser; nothing else is left for them to press.
  signedIn = true
  app.events.emit({
    id: "evt_signed_in",
    created: Date.now(),
    type: "mcp.status.changed",
    location: { directory },
    data: { server: "rhobear" },
  } as never)
  await app.waitForFrame((frame) => !frame.includes("sign-in.example"), { maxPasses: 2000 })
  await Bun.sleep(500)
  // Neither the sign-in nor the server list is left in the way.
  expect(app.captureCharFrame()).not.toContain("Sign in required")
  expect(app.captureCharFrame()).not.toContain("Authorize rhobear")
  expect(app.captureCharFrame()).toContain("Connected rhobear")
}, 30000)
