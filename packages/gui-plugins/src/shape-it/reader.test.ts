import { expect, test } from "bun:test"
import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three"
import { paintFaces, sideBySide } from "./read-model"

test("a face keeps its one colour on all three corners", () => {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(18), 3))
  paintFaces(geometry, Uint32Array.from([0xff0000, 0x0000ff]))

  const color = geometry.getAttribute("color")
  expect(color.count).toBe(6)
  expect([0, 1, 2].map((corner) => color.getX(corner))).toEqual([1, 1, 1])
  expect([3, 4, 5].map((corner) => color.getZ(corner))).toEqual([1, 1, 1])
  expect(color.getX(3)).toBe(0)
})

test("the plates of a project stand beside each other, the first where it was", () => {
  const plates = [20, 40, 10].map((width) => new Group().add(new Mesh(new BoxGeometry(width, 5, 5))))

  sideBySide(plates)
  const spans = plates.map((plate) => new Box3().setFromObject(plate, true)).map((box) => [box.min.x, box.max.x])

  expect(spans[0]).toEqual([-10, 10])
  expect(spans[1][0]).toBeGreaterThan(spans[0][1])
  expect(spans[2][0]).toBeGreaterThan(spans[1][1])
})
