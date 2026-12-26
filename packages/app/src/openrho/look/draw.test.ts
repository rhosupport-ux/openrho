import { expect, test } from "bun:test"
import { dotPlaces, shades } from "./draw"

const picture = (count: number, light: (column: number, row: number) => number) => {
  const pixels = new Uint8ClampedArray(count * count * 4)

  for (let row = 0; row < count; row++)
    for (let column = 0; column < count; column++) pixels.fill(light(column, row), (row * count + column) * 4)

  return shades(pixels, count)
}

test("dark places get dots, light ones none, and the words keep their ground", () => {
  const half = picture(40, (column) => (column < 20 ? 10 : 250))
  const places = dotPlaces(half, 10, -9)
  const lefts = places.filter((_, index) => index % 2 === 0)
  expect(lefts.length).toBeGreaterThan(200)
  expect(lefts.every((left) => left < 200)).toBe(true)

  const hole = { left: 0, top: 150, right: 400, bottom: 250 }
  const free = dotPlaces(half, 10, -9, [hole])
  expect(free.length).toBeLessThan(places.length)
  expect(free.filter((_, index) => index % 2 === 1).some((top) => top > 150 && top < 250)).toBe(false)
})

test("a picture of one colour draws nothing wild", () => {
  expect(
    dotPlaces(
      picture(24, () => 255),
      10,
      -9,
    ),
  ).toEqual([])
})
