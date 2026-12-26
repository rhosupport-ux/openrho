import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { SessionMessageInfo } from "@openrho/client"
import { madeIn, openMade } from "../../src/component/made"

const tool = (name: string, input: Record<string, unknown>, status = "completed") => ({
  type: "tool",
  id: `${name}-${JSON.stringify(input)}`,
  name,
  state: { status, input, content: [] },
})
const reply = (...content: unknown[]) =>
  ({ type: "assistant", time: { created: Date.now() }, content }) as unknown as SessionMessageInfo
const text = (words: string) => ({ type: "text", text: words })

test("what a turn made: files it wrote, links it gave, files it names that are there", () => {
  const here = new Set(["/work/out/cube.3mf"].map((file) => path.resolve(file)))
  const made = madeIn(
    [
      reply(tool("write", { path: "cube.stl" }), tool("write", { path: "notes.txt" }), tool("read", { path: "a.png" })),
      reply(tool("write", { path: "/work/page.html" }, "error")),
      reply(
        text(
          "Saved out/cube.3mf and gone.glb. See https://x.rhobear.ai/m/dragon.glb?sig=1, or the docs at https://bun.sh/docs/install.html.",
        ),
      ),
    ],
    "/work",
    (file) => here.has(file),
  )

  expect(made.map((thing) => [thing.kind, thing.name])).toEqual([
    ["3D model", "cube.stl"],
    ["3D model", "cube.3mf"],
    ["3D model", "dragon.glb"],
  ])
  expect(made[0]?.target).toBe(path.resolve("/work/cube.stl"))
  expect(made[2]?.target).toBe("https://x.rhobear.ai/m/dragon.glb?sig=1")
})

test("one press: ShapeRho for a model when it is there, else the computer's program; over ssh the path", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rho-made-"))
  const file = path.join(root, "cube.stl")
  await writeFile(file, "solid cube")
  const ran: string[][] = []
  const open = {
    url: async (url: string) => ran.push(["url", url]),
    file: async (target: string) => ran.push(["file", target]),
    start: (program: string, args: string[]) => ran.push(["start", program, ...args]),
  }
  const here = { ssh: false, platform: "linux" as NodeJS.Platform, env: {} }
  const model = { kind: "3D model" as const, name: "cube.stl", target: file }

  expect((await openMade(model, here, open)).message).toContain("app.rhobear.ai")
  expect(ran.pop()).toEqual(["file", file])

  const shape = path.join(root, "Programs/rhobear-shaperho/ShapeRho.exe")
  await mkdir(path.dirname(shape), { recursive: true })
  await writeFile(shape, "")
  await openMade(model, { ...here, platform: "win32", env: { LOCALAPPDATA: root } }, open)
  expect(ran.pop()).toEqual(["start", shape, file])

  await openMade({ kind: "page", name: "a.html", target: "https://rhobear.ai/a.html" }, here, open)
  expect(ran.pop()).toEqual(["url", "https://rhobear.ai/a.html"])

  const away = await openMade(model, { ...here, ssh: true }, open)
  expect(away.message).toContain(file)
  expect(away.copy).toBe(file)
  const gone = await openMade({ ...model, target: path.join(root, "no.stl") }, here, open)
  expect(gone.message).toContain("no.stl")
  expect(ran).toEqual([])
  await rm(root, { recursive: true, force: true })
})

test("a generator's result counts even unnamed in the reply; a search's does not", () => {
  const made = (name: string, output: string) =>
    madeIn(
      [reply({ type: "tool", id: name, name, state: { status: "completed", input: {}, content: [text(output)] } })],
      "/work",
      () => false,
    ).map((thing) => thing.name)

  expect(made("rhobear_shaperho_make", "Ready: https://m.rhobear.ai/a/fox.glb")).toEqual(["fox.glb"])
  expect(made("rhobear-search_image_search", "https://example.com/cat.png")).toEqual([])
  expect(made("websearch", "https://example.com/dog.png")).toEqual([])
})

test("a file only named counts when it was saved during the turn, not when it was there before", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rho-made-new-"))
  await writeFile(path.join(root, "old.png"), "")
  await utimes(path.join(root, "old.png"), new Date(0), new Date(0))
  const turn = reply(text("Your logo is old.png, and I rendered new.png."))
  await writeFile(path.join(root, "new.png"), "")

  expect(madeIn([turn], root).map((thing) => thing.name)).toEqual(["new.png"])
  await rm(root, { recursive: true, force: true })
})

test("a name no file call can take does not break the screen", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rho-made-bad-"))
  await writeFile(path.join(root, "notes.txt"), "")

  expect(madeIn([reply(text(`Compare notes.txt/preview.png with ${"a".repeat(300)}.png`))], root)).toEqual([])
  await rm(root, { recursive: true, force: true })
})

test("a network path in a reply is never looked at: Windows would sign in to it", () => {
  const asked: string[] = []
  madeIn(
    [reply(text("See \\\\files.example\\share\\plot.png and //cdn.example.com/img/logo.svg and /\\host\\a.png"))],
    "/work",
    (file) => {
      asked.push(file)
      return true
    },
  )

  expect(asked).toEqual([])
})

test("what was changed last is the newest", () => {
  const made = madeIn(
    [reply(tool("write", { path: "a.html" }), tool("write", { path: "b.html" }), tool("edit", { path: "a.html" }))],
    "/work",
  )

  expect(made.map((thing) => thing.name)).toEqual(["b.html", "a.html"])
})
