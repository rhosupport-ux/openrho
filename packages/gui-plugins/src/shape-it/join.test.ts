import { describe, expect, test } from "bun:test"
import { applied, join, recognize, type Part } from "./join"

const part = (id: string, more: Partial<Part> = {}): Part => ({
  id,
  name: id,
  place: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  color: "#8455c4",
  cut: null,
  paint: null,
  mesh: { key: `${id}-mesh`, data: undefined },
  ...more,
})

const at = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]

describe("joining a person's and an agent's model", () => {
  const base = [part("lid"), part("box")]

  test("the person's move and the agent's colour on one part both stay", () => {
    const mine = [part("lid", { place: at(20) }), part("box")]
    const changes = join({ base, mine, theirs: [part("lid", { color: "#ff0000" }), part("box")] })

    expect(changes).toEqual([{ type: "set", id: "lid", fields: { color: "#ff0000" } }])
    expect(applied(mine, changes)[0]).toEqual(part("lid", { place: at(20), color: "#ff0000" }))
  })

  test("where both changed the same thing, the person's stays", () => {
    const mine = [part("lid", { color: "#00ff00" }), part("box")]

    expect(join({ base, mine, theirs: [part("lid", { color: "#ff0000" }), part("box")] })).toEqual([])
  })

  test("a part each of them added stays", () => {
    const mine = [...base, part("knob")]

    const changes = join({ base, mine, theirs: [...base, part("foot")] })
    expect(applied(mine, changes).map((item) => item.id)).toEqual(["lid", "box", "knob", "foot"])
  })

  test("a part the person took away does not come back", () => {
    expect(join({ base, mine: [part("box")], theirs: [part("lid", { color: "#ff0000" }), part("box")] })).toEqual([])
  })

  test("a part the agent took away goes, unless the person changed it", () => {
    expect(join({ base, mine: base, theirs: [part("box")] })).toEqual([{ type: "remove", id: "lid" }])
    expect(join({ base, mine: [part("lid", { place: at(5) }), part("box")], theirs: [part("box")] })).toEqual([])
  })

  test("a place rounded by a file is no change", () => {
    expect(join({ base, mine: base, theirs: [part("lid", { place: at(0.0004) }), part("box")] })).toEqual([])
  })

  test("a file that lost its ids is recognized by the names, each once", () => {
    const pins = [part("a", { name: "pin" }), part("b", { name: "pin" })]
    const found = recognize([part("1", { name: "pin" }), part("2", { name: "pin" }), part("3", { name: "pin" })], pins)

    expect(found.map((item) => item.id)).toEqual(["a", "b", "3"])
  })
})
