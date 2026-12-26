import { expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { unzip } from "../../vendor/shaperho-editor/a/reader.js"
import { savesInPlace } from "./beside"
import { distance } from "./join"
import { loadDoor } from "./plug"

test("the pinned editor reads its own file back as the same parts, ids included", async () => {
  const door = await loadDoor()
  const stl = new TextEncoder().encode(tetrahedron())
  const parts = await door.read(stl, "owl.stl")
  const moved = parts.map((part) => ({ ...part, color: "#2f7f86" }))
  const again = await door.read(await door.write(moved), "owl shaped.3mf")

  expect(parts).toHaveLength(1)
  expect(again.map((part) => part.id)).toEqual(parts.map((part) => part.id))
  expect(distance(again, moved)).toBe(0)
})

test("only a 3MF the editor can write back whole is saved in place", async () => {
  const door = await loadDoor()
  const own = await door.write(await door.read(new TextEncoder().encode(tetrahedron()), "owl.stl"))
  const main = "3D/3dmodel.model"

  const files = await Promise.all(
    [...unzip(own)].map(async ([name, file]) => [name, new TextDecoder().decode(await file.bytes())] as const),
  )

  const model = files.find(([name]) => name === main)![1]

  const inPlace = (text: string, more: [string, string][] = []) =>
    savesInPlace("owl.3mf", zip([...files.filter(([name]) => name !== main), [main, text], ...more]))

  expect(await savesInPlace("Owl.3MF", own)).toBe(true)
  expect(await inPlace(model)).toBe(true)
  // An agent's own change: another color.
  expect(await inPlace(model.replace("</m:colorgroup>", '<m:color color="#D64545FF"/>$&'))).toBe(true)

  // What a slicer, a picture or a person added is lost in a save, so these are copied.
  expect(await inPlace(model, [["Metadata/project_settings.config", "{}"]])).toBe(false)
  expect(await inPlace(model, [["Metadata/thumbnail.png", "png"]])).toBe(false)
  expect(await inPlace(model, [["Cura/settings.cfg", "a"]])).toBe(false)
  expect(await inPlace(model.replace("<resources>", '<metadata name="Designer">Ann</metadata>$&'))).toBe(false)
  expect(await inPlace(model.replace('type="model"', 'type="support"'))).toBe(false)
  expect(await inPlace(model.replace("<triangle ", '<triangle paint_color="4" '))).toBe(false)
  expect(await inPlace(model.replace("<resources>", '$&<m:texture2d id="7" path="/a.png"/>'))).toBe(false)
  expect(await inPlace(model.replace(">ShapeRho<", ">Other<"))).toBe(false)
  expect(await savesInPlace("owl.3mf", new TextEncoder().encode("PK no zip"))).toBe(false)
})

// The skill's script needs Python, which a build machine may lack.
test.skipIf(!Bun.which("python3"))(
  "the skill's own script moves and colors one part and keeps the file in place",
  async () => {
    const door = await loadDoor()
    const [lid] = await door.read(new TextEncoder().encode(tetrahedron()), "owl.stl")
    const skill = await Bun.file(path.join(import.meta.dir, "../../../../.openrho/skills/shape-it/SKILL.md")).text()
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "shape-it-"))
    const file = path.join(directory, "vase.3mf")

    const start = [
      { ...lid, id: "Vase", name: 'Vase & "lid" <b>' },
      { ...lid, id: "Foot", name: "Foot" },
    ]

    try {
      await fs.writeFile(file, await door.write(start))
      const script = /```python\n([\s\S]+?)```/.exec(skill)![1].replace('"FILE", "PART"', '"vase.3mf", "Vase"')
      const ran = Bun.spawnSync(["python3", "-c", script], { cwd: directory })
      const bytes = new Uint8Array(await fs.readFile(file))
      const [vase, foot] = await door.read(bytes, "vase.3mf")

      expect(ran.exitCode).toBe(0)
      expect(await savesInPlace(file, bytes)).toBe(true)
      expect(distance([foot], [start[1]])).toBe(0)
      expect({ id: vase.id, name: vase.name, color: vase.color.toLowerCase() }).toEqual({
        id: "Vase",
        name: 'Vase & "lid" <b>',
        color: "#d64545",
      })
      expect(distance([vase], [start[0]])).toBe(2)
    } finally {
      await fs.rm(directory, { recursive: true })
    }
  },
)

/** A zip whose files are not packed, without checksums: the editor's reader does not ask for them. */
function zip(files: readonly (readonly [string, string])[]) {
  const local: Buffer[] = []
  const list: Buffer[] = []

  for (const [name, text] of files) {
    const at = local.reduce((sum, part) => sum + part.length, 0)
    const size = Buffer.byteLength(text)
    const head = Buffer.alloc(30)
    const entry = Buffer.alloc(46)

    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt32LE(size, 18)
    head.writeUInt32LE(size, 22)
    head.writeUInt16LE(name.length, 26)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt32LE(size, 20)
    entry.writeUInt32LE(size, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    local.push(head, Buffer.from(name + text))
    list.push(entry, Buffer.from(name))
  }

  const end = Buffer.alloc(22)

  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(Buffer.concat(list).length, 12)
  end.writeUInt32LE(Buffer.concat(local).length, 16)

  return new Uint8Array(Buffer.concat([...local, ...list, end]))
}

function tetrahedron() {
  const points = ["0 0 0", "20 0 0", "0 20 0", "0 0 20"]

  const faces = [
    [0, 2, 1],
    [0, 1, 3],
    [0, 3, 2],
    [1, 2, 3],
  ]

  return `solid owl\n${faces.map((face) => `facet normal 0 0 0\nouter loop\n${face.map((point) => `vertex ${points[point]}`).join("\n")}\nendloop\nendfacet`).join("\n")}\nendsolid owl`
}
