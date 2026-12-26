import { expect, test } from "bun:test"
import { createAppFixture } from "../fixture/app"
import { json } from "../fixture/tui-client"

test("/market offers nothing to add while it cannot read what is already added", async () => {
  const patches: unknown[] = []
  const location = {
    directory: "/tmp/openrho",
    project: { id: "project", directory: "/tmp/openrho", canonical: "/tmp/openrho" },
  }
  await using app = await createAppFixture({
    config: { animations: false },
    fetch: async (url, request) => {
      if (url.pathname === "/api/config") return json({ message: "offline" }, { status: 503 })
      if (url.pathname === "/api/guard/folder") return json({ location, data: [] })
      if (url.pathname === "/api/mcp") return json({ location, data: [] })
      if (url.pathname !== "/api/experimental/config" || request.method !== "PATCH") return undefined
      patches.push(await request.json())
      return new Response(null, { status: 204 })
    },
  })
  await app.ready
  await app.waitForFrame((frame) => frame.includes("commands"))
  await app.mockInput.typeText("/market")
  await app.waitForFrame((frame) => frame.includes("/market"))
  app.mockInput.pressEnter()
  await app.waitForFrame((frame) => frame.includes("Marketplace"))
  await app.mockInput.typeText("vision")
  await Bun.sleep(500)
  app.mockInput.pressEnter()
  await Bun.sleep(500)

  // An add now would write a fresh deny over the families the person had already added.
  expect(app.captureCharFrame()).not.toContain("Add Vision?")
  expect(patches).toEqual([])
})
