import { expect, test } from "bun:test"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { standModel } from "./read-model"
import { sealed } from "./sealed"

const text = (value: ReturnType<typeof gltf>) => new TextEncoder().encode(JSON.stringify(value))

const triangle = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)

const gltf = (uri: string, more: { images?: { uri: string }[] } = {}) => ({
  asset: { version: "2.0" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  buffers: [{ byteLength: 36, uri }],
  ...more,
})

const inside = `data:application/octet-stream;base64,${triangle.toString("base64")}`

/** A binary glTF of these pieces of JSON; the last one is what a loader takes. */
function glb(...pieces: ReturnType<typeof gltf>[]) {
  const chunks = pieces.map((piece) => {
    const json = Buffer.from(JSON.stringify(piece))
    const head = Buffer.alloc(8)
    const body = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")])

    head.writeUInt32LE(body.length, 0)
    head.writeUInt32LE(0x4e4f534a, 4)

    return Buffer.concat([head, body])
  })

  const head = Buffer.alloc(12)

  head.write("glTF", 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 8)

  return new Uint8Array(Buffer.concat([head, ...chunks]))
}

const show = (bytes: Uint8Array) => standModel({ things: [], gltf: [{ name: "a.gltf", bytes }], notes: [] })

test("a model that names an address calls nobody when it is opened", async () => {
  const heard: string[] = []

  const server = createServer((request, response) => {
    heard.push(request.url ?? "")
    response.end(triangle)
  })

  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  // SAFETY: a server that listens on a port has an address with one
  const port = (server.address() as AddressInfo).port
  const address = (name: string) => `http://127.0.0.1:${port}/${name}`

  await expect(show(text(gltf(address("text"))))).rejects.toThrow()
  await expect(show(glb(gltf(address("binary"))))).rejects.toThrow()
  await expect(show(glb(gltf(inside), gltf(address("second"))))).rejects.toThrow()
  server.close()
  expect(heard).toEqual([])
})

test("a model that brings everything itself opens as it is", async () => {
  const own = text(gltf(inside))

  expect(sealed(own)).toBe(own)
  expect((await show(own)).parts).toBe(1)
  expect((await show(glb(gltf(inside)))).parts).toBe(1)
})

test("a picture that lies elsewhere is left out, and the shape still opens", () => {
  const file = gltf(inside, { images: [{ uri: "https://example.com/seen.png" }, { uri: " //example.com/b.png" }] })

  for (const bytes of [sealed(text(file)), sealed(glb(file))]) {
    const said = new TextDecoder().decode(bytes)

    expect(said).not.toContain("example.com")
    expect(said).toContain(inside)
  }
})
