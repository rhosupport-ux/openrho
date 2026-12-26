import { describe, expect, test } from "bun:test"
import { diagramName, fromDiagram } from "./from-diagram"

// A fixed letter width, as a test has no fonts. In the app the caller leaves it out.
const measurer = { width: (text: string, size: number) => text.length * size * 0.55 }

const chart = `flowchart LR
subgraph H[House]
A[Leave the house] -->|rain| B{Umbrella?}
end
B -.-> C((Go))
style A fill:#ffffdd`

describe("a drawn plan becomes boxes one can move", () => {
  test("every box, arrow and group is there, with its words", async () => {
    const pieces = await fromDiagram(chart, { measurer })
    const of = (type: string) => pieces!.filter((item) => item.type === type)

    expect(of("rectangle").map((item) => item.label?.text)).toEqual(["Leave the house"])
    expect(of("diamond").map((item) => item.label?.text)).toEqual(["Umbrella?"])
    expect(of("ellipse").map((item) => item.label?.text)).toEqual(["Go"])
    expect(of("frame").map((item) => item.name)).toEqual(["House"])
    expect(of("arrow").map((item) => [item.start?.id, item.end?.id, item.label?.text])).toEqual([
      ["A", "B", "rain"],
      ["B", "C", undefined],
    ])
  })

  test("the arrows hold on to their boxes, a dotted one stays dotted", async () => {
    const pieces = await fromDiagram(chart, { measurer })
    const ids = new Set(pieces!.map((item) => item.id))
    const arrows = pieces!.filter((item) => item.type === "arrow")

    expect(arrows.every((item) => ids.has(item.start!.id) && ids.has(item.end!.id))).toBe(true)
    expect(arrows.map((item) => item.strokeStyle)).toEqual(["solid", "dotted"])
  })

  test("boxes stand where the drawing had them, side by side and not on each other", async () => {
    const pieces = await fromDiagram(chart, { measurer })
    const [a, b, c] = ["A", "B", "C"].map((id) => pieces!.find((item) => item.id === id)!)

    expect(a!.x! + a!.width!).toBeLessThan(b!.x!)
    expect(b!.x! + b!.width!).toBeLessThan(c!.x!)
  })

  test("an arrow runs through the free space between its boxes, long enough to see", async () => {
    const pieces = await fromDiagram(chart, { measurer })
    const [a, b, c] = ["A", "B", "C"].map((id) => pieces!.find((item) => item.id === id)!)
    const [first, second] = pieces!.filter((item) => item.type === "arrow")

    for (const [arrow, from, to] of [
      [first!, a!, b!],
      [second!, b!, c!],
    ] as const) {
      expect(arrow.x!).toBeGreaterThan(from.x! + from.width!)
      expect(arrow.x! + arrow.width!).toBeLessThan(to.x!)
      expect(arrow.width!).toBeGreaterThan(30)
    }
  })

  test("an arrow that goes up or back starts at its own box", async () => {
    const pieces = await fromDiagram("flowchart LR\nA[Hall] --> B[Kitchen]\nA --> C[Stairs]\nC --> A", { measurer })
    const find = (id: string) => pieces!.find((item) => item.id === id)!

    for (const arrow of pieces!.filter((item) => item.type === "arrow")) {
      const points = arrow.points as [number, number][]
      const from = find(arrow.start!.id)
      const to = find(arrow.end!.id)
      const middle = (box: typeof from) => [box.x! + box.width! / 2, box.y! + box.height! / 2] as const

      expect(points[0]).toEqual([0, 0])
      expect(Math.sign(Math.round(points[1]![0]))).toBe(Math.sign(Math.round(middle(to)[0] - middle(from)[0])))
      expect(Math.sign(Math.round(points[1]![1]))).toBe(Math.sign(Math.round(middle(to)[1] - middle(from)[1])))
      expect(Math.abs(arrow.x! - middle(from)[0])).toBeLessThan(from.width! / 2 + 7)
      expect(Math.abs(arrow.y! - middle(from)[1])).toBeLessThan(from.height! / 2 + 7)
    }
  })

  test("a colour the plan gave stays", async () => {
    const pieces = await fromDiagram(chart, { measurer })

    expect(pieces!.find((item) => item.id === "A")!.backgroundColor?.toLowerCase()).toBe("#ffffdd")
  })

  test("a group holds its own boxes", async () => {
    const pieces = await fromDiagram(chart, { measurer })

    expect([...pieces!.find((item) => item.type === "frame")!.children!].sort()).toEqual(["A", "B"])
  })

  test("a kind it cannot turn into boxes says so and makes nothing", async () => {
    expect(await fromDiagram('pie\n "Dogs" : 3', { measurer })).toBeUndefined()
    expect(await fromDiagram("no diagram at all", { measurer })).toBeUndefined()
  })
})

describe("the board says what the picture says", () => {
  const label = async (text: string) => {
    const pieces = await fromDiagram(`flowchart LR\nA["${text}"] --> B[End]`, { measurer })

    return pieces!.find((item) => item.id === "A")!.label!.text
  }

  test("markup in a label is read, not shown", async () => {
    expect(await label("<b>Bold</b> &amp; more")).toBe("Bold & more")
    expect(await label("line one<br/>line two")).toBe("line one\nline two")
    expect(await label("`**Strong** words`")).toBe("Strong words")
  })

  test("plain words stay as they were typed", async () => {
    expect(await label("a < b & c")).toBe("a < b & c")

    const long = "a very long label that the picture breaks into lines because it goes on and on and on"

    expect(await label(long)).toBe(long)
  })

  test("an arrow's words and a group's name too", async () => {
    const pieces = await fromDiagram(
      'flowchart LR\nsubgraph S ["<i>Our</i> house"]\nA[One] -->|"yes<br/>please"| B[Two]\nend',
      { measurer },
    )

    expect(pieces!.find((item) => item.type === "arrow")!.label!.text).toBe("yes\nplease")
    expect(pieces!.find((item) => item.type === "frame")!.name).toBe("Our house")
    expect(diagramName('flowchart LR\nA["<b>Front</b> &amp; back"] --> B')).toBe("Front back")
  })
})

describe("every arrow can be seen", () => {
  const arrows = async (lines: string) =>
    (await fromDiagram(`flowchart LR\n${lines}`, { measurer }))!.filter((item) => item.type === "arrow")

  test("a box that points at itself has a loop above it", async () => {
    const [loop] = await arrows("A[Again] --> A")

    expect(loop!.width).toBeGreaterThan(10)
    expect(loop!.height).toBeGreaterThan(10)
    // It moves with its box as one group; tied to it at both ends it would fold up.
    expect(loop!.groupIds).toEqual(["A-loop"])
    expect(loop!.start).toBeUndefined()
  })

  test("two between the same boxes, or one there and one back, lie side by side", async () => {
    for (const lines of ["A[One] --> B[Two]\nA --> B", "A[One] --> B[Two]\nB --> A"]) {
      const rows = (await arrows(lines)).map((item) => item.y!)

      expect(Math.abs(rows[0]! - rows[1]!)).toBeGreaterThan(10)
    }
  })
})
