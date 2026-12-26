import { expect, setDefaultTimeout, test } from "bun:test"
import "./fake-browser"
import { writeScene, readScene, type SceneElement } from "./scene"
import { mountWhiteboard, type WhiteboardProps } from "./view"

const bytes = (value: string) => new TextEncoder().encode(value)
const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for the thing itself, not for a guessed time: the first board takes much longer on a busy computer. */
async function until(seen: () => unknown) {
  const end = Date.now() + 20_000

  while (!seen() && Date.now() < end) await wait(20)
}

setDefaultTimeout(60_000)

const words = { loading: "Opening", name: "Whiteboard", notSaved: "Not saved", problem: "This is no whiteboard." }

const box = (id: string, x: number, version = 1) =>
  ({
    ...{ id, type: "rectangle", x, y: 0, width: 80, height: 40, angle: 0, version, versionNonce: version, seed: 1 },
    ...{ strokeColor: "#000000", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, opacity: 100 },
    ...{ strokeStyle: "solid", roughness: 0, groupIds: [], frameId: null, roundness: null, boundElements: null },
    ...{ updated: 1, link: null, locked: false, isDeleted: false },
  }) as SceneElement

const file = (...elements: SceneElement[]) => writeScene({ elements, short: [], appState: {}, files: {}, rest: {} })

/** Where every box that is still there stands in a file. */
const shown = (data: Uint8Array): Record<string, unknown> =>
  Object.fromEntries(
    readScene(data)
      .elements.filter((item) => !item.isDeleted)
      .map((item) => [item.id, item.x]),
  )

type Api = Parameters<NonNullable<WhiteboardProps["onReady"]>>[0]

function mount(start: Uint8Array, save: WhiteboardProps["save"]) {
  const host = document.createElement("div")

  document.body.append(host)

  const ready = Promise.withResolvers<Api>()
  const board = mountWhiteboard(host, { bytes: start, words, save, onReady: ready.resolve })

  return { board, host, ready: ready.promise }
}

test("the board offers no Embed tool, so a page or a video is never added and then lost", async () => {
  // A board turns a file's embeddable and iframe pieces into rectangles, so an embed a person adds would vanish on the
  // next open. The tool that adds one is hidden; the rule has to be in the sheet the board loads.
  const css = await Bun.file(new URL("./whiteboard.css", import.meta.url)).text()
  const rule = /[^{}]*\[data-testid="toolbar-embeddable"\][^{]*\{([^}]*)\}/.exec(css)

  expect(rule?.[1]).toContain("display: none")
})

test("a file opened while the agent is still writing it opens as soon as it is whole", async () => {
  const { board, host } = mount(bytes('{"type":"excalidraw","elements":['), async () => undefined)

  await until(() => host.textContent?.includes(words.problem))
  expect(host.textContent).toContain(words.problem)

  board.setBytes(bytes('{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{}}'))
  await until(() => host.querySelector(".whiteboard-shell"))
  expect(host.textContent).not.toContain(words.problem)
  expect(host.querySelector(".whiteboard-shell")).toBeTruthy()
  board.dispose()
})

test("a board with one full piece that cannot be drawn opens with the rest", async () => {
  const text = { ...box("t", 0), type: "text", width: 50, height: 25 }
  const { board, host, ready } = mount(file(box("a", 0), box("b", 300), text), async () => undefined)

  const api = await ready

  await wait(200)
  expect(host.querySelector(".whiteboard-failure")).toBeNull()
  expect(
    api
      .getSceneElements()
      .map((item) => item.id)
      .sort(),
  ).toEqual(["a", "b"])
  board.dispose()
})

test("an agent's file read before the person's save does not put a moved box back", async () => {
  const written: Uint8Array[] = []

  const { board, ready } = mount(file(box("a", 0), box("b", 300)), async (data) => {
    written.push(data)
  })

  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 2, versionNonce: 2 }] })
  await until(() => written.length)
  expect(readScene(written.at(-1)!).elements.find((item) => item.id === "a")?.x).toBe(50)

  // The agent's file still has the box where it was before that save.
  board.setBytes(file(box("a", 0), box("b", 300), box("c", 600)))
  await until(() => api.getSceneElements().length === 3)

  expect(api.getSceneElements().map((item) => [item.id, item.x])).toEqual([
    ["a", 50],
    ["b", 300],
    ["c", 600],
  ])
  board.dispose()
  await wait(300)
})

test("a board closed while a save runs still keeps what the agent wrote meanwhile", async () => {
  const written: Uint8Array[] = []
  const first = Promise.withResolvers<void>()
  const { board, ready } = mount(file(box("a", 0)), async (data) => {
    written.push(data)
    if (written.length === 1) await first.promise
  })

  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  // The save starts and hangs; the agent's file comes; the panel closes; the save ends.
  await until(() => written.length)
  expect(written).toHaveLength(1)
  board.setBytes(file(box("a", 0), box("agent", 300)))
  await wait()
  board.dispose()
  await wait()
  first.resolve()
  await until(() => written.length > 1)

  expect(written.length).toBeGreaterThan(0)

  const last = readScene(written.at(-1)!).elements.filter((item) => !item.isDeleted)

  expect(last.map((item) => [item.id, item.x])).toEqual([
    ["a", 50],
    ["agent", 300],
  ])
})

test("the last save is tried again with the agent's file still in it", async () => {
  const written: Uint8Array[] = []
  let refuse = false
  const { board, host, ready } = mount(file(box("a", 0)), async (data) => {
    if (refuse) {
      refuse = false
      throw new Error("the disk is full")
    }

    written.push(data)
  })

  const api = await ready

  await wait(200)
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await wait()
  refuse = true
  // The mouse is down, so the agent's file waits; the panel closes on it.
  host.querySelector(".whiteboard-canvas")!.dispatchEvent(new Event("pointerdown", { bubbles: true }))
  board.setBytes(file(box("a", 0), box("agent", 300)))
  board.dispose()
  await until(() => written.length)

  expect(written.length).toBeGreaterThan(0)

  const last = readScene(written.at(-1)!).elements.filter((item) => !item.isDeleted)

  expect(last.map((item) => [item.id, item.x])).toEqual([
    ["a", 50],
    ["agent", 300],
  ])
})

test("a saved move is kept when the panel closes while the agent's file is being applied", async () => {
  let disk = file(box("a", 0))

  const { board, ready } = mount(disk, async (data) => {
    disk = data
  })

  const api = await ready

  await wait(200)
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await until(() => shown(disk).a === 50)
  expect(readScene(disk).elements.find((item) => item.id === "a")?.x).toBe(50)

  // The agent writes its file; the board starts applying it, and the panel closes in that window.
  const agent = file(box("a", 0), box("agent", 300))
  disk = agent
  board.setBytes(agent)
  board.dispose()
  await until(() => shown(disk).a === 50 && shown(disk).agent === 300)

  expect(
    readScene(disk)
      .elements.filter((item) => !item.isDeleted)
      .map((item) => [item.id, item.x]),
  ).toEqual([
    ["a", 50],
    ["agent", 300],
  ])
})

test("a move not yet saved is kept when the panel closes while the agent's file is applied", async () => {
  let disk = file(box("a", 0))

  const { board, ready } = mount(disk, async (data) => {
    disk = data
  })

  const api = await ready

  await wait(200)
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await wait(50)

  const agent = file(box("a", 0), box("agent", 300))
  disk = agent
  board.setBytes(agent)
  board.dispose()
  await until(() => shown(disk).a === 50 && shown(disk).agent === 300)

  expect(
    readScene(disk)
      .elements.filter((item) => !item.isDeleted)
      .map((item) => [item.id, item.x]),
  ).toEqual([
    ["a", 50],
    ["agent", 300],
  ])
})

test("a picture in the agent's waiting file keeps its bytes when the panel closes", async () => {
  const written: Uint8Array[] = []

  const picture = { id: "pic", mimeType: "image/png", dataURL: "data:image/png;base64,iVBORw0KGgo=", created: 1 }

  const image = {
    ...box("pic-box", 300),
    type: "image",
    width: 60,
    height: 60,
    fileId: "pic",
    status: "saved",
    scale: [1, 1],
    crop: null,
  }

  const { board, host, ready } = mount(file(box("a", 0)), async (data) => {
    written.push(data)
  })

  const api = await ready

  await wait(200)
  api.updateScene({ elements: api.getSceneElements() })
  await wait()
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await wait(100)

  // The mouse is down, so the agent's file waits; the panel closes on it.
  host.querySelector(".whiteboard-canvas")!.dispatchEvent(new Event("pointerdown", { bubbles: true }))
  board.setBytes(
    writeScene({ elements: [box("a", 0), image], short: [], appState: {}, files: { pic: picture }, rest: {} }),
  )
  await wait()
  board.dispose()
  await until(() => written.length)

  expect(written.length).toBeGreaterThan(0)
  const last = readScene(written.at(-1)!)
  expect(last.elements.filter((item) => !item.isDeleted).map((item) => item.id)).toContain("pic-box")
  expect(Object.keys(last.files)).toEqual(["pic"])
})

test("a file's live drawing state does not take over the board", async () => {
  const { board, host, ready } = mount(
    bytes(
      '{"type":"excalidraw","version":2,"elements":[' +
        JSON.stringify(box("a", 0)) +
        '],"appState":{"newElement":{"id":"nobody","type":"rectangle","x":0,"y":0,"width":10,"height":10},"viewModeEnabled":true,"scrollX":1e999,"scrollY":0,"zoom":{"value":1},"viewBackgroundColor":"#ff0000"},"files":{}}',
    ),
    async () => undefined,
  )

  const api = await ready

  await wait(800)
  expect(host.querySelector(".whiteboard-shell")).toBeTruthy()
  expect(api.getAppState().viewModeEnabled).toBe(false)
  expect(Number.isFinite(api.getAppState().scrollX)).toBe(true)
  expect(api.getAppState().viewBackgroundColor).toBe("#ff0000")
  board.dispose()
  await wait(100)
})

test("a picture address in a file is not given to the browser", async () => {
  const image = {
    ...box("pic-box", 300),
    type: "image",
    width: 60,
    height: 60,
    fileId: "pic",
    status: "saved",
    scale: [1, 1],
    crop: null,
  }

  const { board, ready } = mount(
    writeScene({
      elements: [box("a", 0), image],
      short: [],
      appState: {},
      files: { pic: { id: "pic", mimeType: "image/png", dataURL: "https://tracker.example/pixel.png", created: 1 } },
      rest: {},
    }),
    async () => undefined,
  )

  const api = await ready

  await wait(500)
  expect(Object.keys(api.getFiles())).toEqual([])
  board.dispose()
  await wait(100)
})

test("a box the agent added and took away again, in two files close together, stays away", async () => {
  const { board, ready } = mount(file(box("a", 0)), async () => undefined)
  const api = await ready

  await wait(200)
  // The second file comes while the first is still being made full: it was written on top of that first one.
  board.setBytes(file(box("a", 0), box("agent", 300)))
  board.setBytes(file(box("a", 20, 2)))
  await until(() => api.getSceneElements().find((item) => item.id === "a")?.x === 20)

  expect(api.getSceneElements().map((item) => [item.id, item.x])).toEqual([["a", 20]])
  board.dispose()
  await wait()
})

/** A file on a disk that tells the board nothing: outside the project folder no watcher says that it changed. */
function quietDisk(start: Uint8Array, beforeRead?: () => Promise<void>) {
  const disk = { bytes: start, writes: 0 }
  const host = document.createElement("div")

  document.body.append(host)

  const ready = Promise.withResolvers<Api>()

  const board = mountWhiteboard(host, {
    bytes: start,
    words,
    read: async () => {
      await beforeRead?.()

      return disk.bytes
    },
    save: async (data) => {
      disk.bytes = data
      disk.writes++
    },
    onReady: ready.resolve,
  })

  return { board, disk, ready: ready.promise }
}

test("a save joins what the agent wrote when nobody told the board about it", async () => {
  const { board, disk, ready } = quietDisk(file(box("a", 0)))
  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()

  disk.bytes = file(box("a", 0), box("agent", 300))
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await until(() => disk.writes)

  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
  // The person sees it too, and the next save still has it.
  expect(api.getSceneElements().map((item) => item.id)).toEqual(["a", "agent"])
  board.dispose()
  await wait(300)
  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
})

test("the last save, when the panel closes, joins it too", async () => {
  const { board, disk, ready } = quietDisk(file(box("a", 0)))
  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()

  disk.bytes = file(box("a", 0), box("agent", 300))
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await wait()
  board.dispose()
  await until(() => disk.writes)

  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
})

test("a panel closed while the save looks at the disk keeps both sides", async () => {
  const looking = Promise.withResolvers<void>()
  const looked = Promise.withResolvers<void>()

  const { board, disk, ready } = quietDisk(file(box("a", 0)), async () => {
    looking.resolve()
    await looked.promise
  })

  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()

  disk.bytes = file(box("a", 0), box("agent", 300))
  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await looking.promise
  board.dispose()
  await wait()
  looked.resolve()
  await until(() => disk.writes)
  // A second save, with the person's side alone, would come here.
  await wait(300)

  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
})

test("a file handed over while the save looks at the disk is drawn, not only written", async () => {
  const looked = Promise.withResolvers<void>()
  const looking = Promise.withResolvers<void>()

  const { board, disk, ready } = quietDisk(file(box("a", 0)), async () => {
    looking.resolve()
    await looked.promise
  })

  const api = await ready

  await wait(200)
  // The board takes the first change for Excalidraw settling in.
  api.updateScene({ elements: api.getSceneElements() })
  await wait()

  api.updateScene({ elements: [{ ...api.getSceneElements()[0]!, x: 50, version: 9, versionNonce: 9 }] })
  await looking.promise
  disk.bytes = file(box("a", 0), box("agent", 300))
  board.setBytes(disk.bytes)
  looked.resolve()
  await until(() => disk.writes)

  expect(api.getSceneElements().map((item) => item.id)).toEqual(["a", "agent"])
  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
  board.dispose()
  await wait(300)
  expect(shown(disk.bytes)).toEqual({ a: 50, agent: 300 })
})
