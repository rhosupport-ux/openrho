import { describe, expect, test } from "bun:test"
import { diagramName } from "./from-diagram"

describe("naming a board made from a diagram", () => {
  test("uses the first words, plain letters and digits only", () => {
    expect(diagramName("flowchart LR\nA[Leave the house] --> B{Umbrella?}")).toBe("Leave the house")
    expect(diagramName("flowchart LR\nA[Paint: walls & doors!] --> B[Go]")).toBe("Paint walls doors")
  })

  test("falls back to plan for a kind that is not a flow, or no diagram", () => {
    expect(diagramName('pie\n "Dogs" : 3')).toBe("plan")
    expect(diagramName("no diagram at all")).toBe("plan")
  })
})
