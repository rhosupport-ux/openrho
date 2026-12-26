import { describe, expect, test } from "bun:test"
import { boxOf, lineAt, slideLines } from "./slide-lines"

const line = (text: string, x: number, y: number) => ({ x, y, width: 100, height: 20, runs: [{ text }] })

describe("the line of a slide somebody clicks on", () => {
  const lines = slideLines([
    { kind: "textBox", lines: [line("Where we sell", 50, 10)] },
    { kind: "shape" },
    { kind: "table", primitives: [{ kind: "textBox", lines: [line("Online 37 %", 50, 60), line("  ", 50, 90)] }] },
  ])

  test("keeps the lines that say something, in tables and charts too", () => {
    expect(lines.map((item) => item.text)).toEqual(["Where we sell", "Online 37 %"])
  })

  test("leaves a list's dot out of its words, and keeps a minus sign", () => {
    const list = slideLines([{ kind: "textBox", lines: [line("•Online 37 %", 0, 0), line("-4 degrees", 0, 30)] }])

    expect(list.map((item) => item.text)).toEqual(["Online 37 %", "-4 degrees"])
  })

  test("is the one under the pointer", () => {
    expect(lineAt(lines, 60, 70)?.text).toBe("Online 37 %")
    expect(lineAt(lines, 150, 30)?.text).toBe("Where we sell")
  })

  test("is none on an empty part", () => {
    expect(lineAt(lines, 300, 300)).toBeUndefined()
  })

  test("is the one painted last where two lie over each other", () => {
    const over = slideLines([{ kind: "textBox", lines: [line("under", 0, 0), line("over", 0, 0)] }])

    expect(lineAt(over, 5, 5)?.text).toBe("over")
  })
})

describe("a line of a text box that is turned", () => {
  // A line across the top of a 100 by 100 box, turned a quarter: the slide draws it down the right side.
  const turned = { kind: "textBox", x: 0, y: 0, w: 100, h: 100, lines: [line("Sideways", 0, 0)] }

  test("is found where the slide draws it, not where it lay before", () => {
    const lines = slideLines([{ ...turned, transform: { rotationDeg: 90 } }])

    expect(lineAt(lines, 90, 50)?.text).toBe("Sideways")
    expect(lineAt(lines, 20, 10)).toBeUndefined()
  })

  test("is found in a mirrored box", () => {
    const lines = slideLines([{ ...turned, lines: [{ ...line("Left", 0, 0), width: 30 }], transform: { flipH: true } }])

    expect(lineAt(lines, 85, 10)?.text).toBe("Left")
    expect(lineAt(lines, 15, 10)).toBeUndefined()
  })

  test("follows the turn of what holds it as well", () => {
    const lines = slideLines([
      {
        kind: "table",
        x: 0,
        y: 0,
        w: 200,
        h: 200,
        transform: { rotationDeg: 180 },
        primitives: [{ ...turned, transform: { rotationDeg: 90 } }],
      },
    ])

    expect(lineAt(lines, 110, 150)?.text).toBe("Sideways")
  })

  test("is marked turned, over the same place", () => {
    const [found] = slideLines([{ ...turned, transform: { rotationDeg: 90 } }])
    const box = boxOf(found!)

    expect([box.left, box.top, box.width, box.height, box.degrees].map(Math.round)).toEqual([40, 40, 100, 20, 90])
  })
})
