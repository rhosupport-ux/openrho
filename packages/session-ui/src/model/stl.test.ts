import { describe, expect, test } from "bun:test"
import { isModelFile, readStl } from "./stl"

const ascii = `solid tile
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 30 0 0
vertex 0 20 0
endloop
endfacet
facet normal 0 0 1
outer loop
vertex 30 0 0
vertex 30 20 5
vertex 0 20 0
endloop
endfacet
endsolid tile
`

function binary(triangles: number[][]) {
  const view = new DataView(new ArrayBuffer(84 + triangles.length * 50))

  view.setUint32(80, triangles.length, true)
  triangles.forEach((corners, index) =>
    corners.forEach((value, at) => view.setFloat32(84 + index * 50 + 12 + at * 4, value, true)),
  )

  return view.buffer
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer

describe("a dropped STL file", () => {
  test("is known by its name", () => {
    expect(isModelFile("Phone stand.STL")).toBe(true)
    expect(isModelFile("stl.txt")).toBe(false)
  })

  test("in words: its triangles and its size in millimetres", () => {
    expect(readStl(bytes(ascii))).toMatchObject({ triangles: 2, size: [30, 20, 5] })
  })

  test("in bytes", () => {
    expect(readStl(binary([[0, 0, 0, 10, 0, 0, 0, 10, 4]]))).toMatchObject({ triangles: 1, size: [10, 10, 4] })
  })

  test("that holds no shape is no model", () => {
    expect(readStl(bytes("solid nothing\nendsolid nothing\n"))).toBeUndefined()
    expect(readStl(bytes("not a model at all"))).toBeUndefined()
    expect(readStl(new ArrayBuffer(0))).toBeUndefined()
    expect(readStl(binary([[0, 0, 0, Number.NaN, 0, 0, 0, 10, 4]]))).toBeUndefined()
  })
})
