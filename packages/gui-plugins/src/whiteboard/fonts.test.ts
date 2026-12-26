import { expect, test } from "bun:test"
import "./fake-browser"
import { makeReady } from "./fonts"
import { readScene } from "./scene"

// "Open as whiteboard" draws words before any board is on the screen. With no path set, Excalidraw asks a public server.
test("whoever measures words first has the fonts beside the app, never on a public server", async () => {
  await import("./fonts")

  expect(window.EXCALIDRAW_ASSET_PATH).toEndWith("/excalidraw/")
})

const scene = (...elements: unknown[]) =>
  readScene(new TextEncoder().encode(JSON.stringify({ type: "excalidraw", version: 2, elements })))

test("a group that names a box nobody made still opens, with the boxes there are", async () => {
  const ready = await makeReady(
    scene(
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 60 },
      { id: "house", type: "frame", x: 0, y: 0, width: 300, height: 100, name: "House", children: ["a", "nobody"] },
    ),
  )

  expect(ready.find((item) => item.id === "a")?.frameId).toBe("house")
  expect(ready.some((item) => item.id === "house")).toBe(true)
})

test("a group an agent adds takes in a box that is already on the board", async () => {
  const before = await makeReady(scene({ id: "a", type: "rectangle", x: 10, y: 10, width: 100, height: 60 }))
  const group = { id: "house", type: "frame", x: 0, y: 0, width: 300, height: 100, name: "House", children: ["a"] }
  const ready = await makeReady(scene(...before, group), before)

  expect(ready.find((item) => item.id === "a")?.frameId).toBe("house")
})

test("a full piece keeps the version its file gave it, so a merge can tell which side is newer", async () => {
  const ready = await makeReady(
    scene({ id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 60, version: 7, versionNonce: 7 }),
  )

  expect(ready[0]!.version).toBe(7)
})

test("one full piece Excalidraw cannot restore does not take the others with it", async () => {
  const base = {
    version: 1,
    versionNonce: 1,
    seed: 1,
    x: 0,
    y: 0,
    angle: 0,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    opacity: 100,
    strokeStyle: "solid",
    roughness: 0,
    groupIds: [],
    frameId: null,
    roundness: null,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    isDeleted: false,
  }

  const ready = await makeReady(
    scene(
      { ...base, id: "a", type: "rectangle", width: 100, height: 60 },
      // An agent hand-editing a saved board can slip on one piece; the rest must still open.
      { ...base, id: "no-text", type: "text", width: 50, height: 25 },
      { ...base, id: "no-points", type: "arrow", width: 50, height: 0 },
      { ...base, id: "words", type: "text", width: 50, height: 25, text: "hello", originalText: "hello" },
    ),
  )

  expect(ready.map((item) => item.id).sort()).toEqual(["a", "words"])
})

test("one piece that cannot be drawn does not take the others with it", async () => {
  const ready = await makeReady(
    scene(
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 60 },
      { id: "broken", type: "text", x: 0, y: 0 },
      { id: "strange", type: "cloud", x: 0, y: 0 },
      { id: "line", type: "arrow", x: 0, y: 0, points: "none", start: { id: "nobody" } },
    ),
  )

  expect(ready.some((item) => item.id === "a")).toBe(true)
})
